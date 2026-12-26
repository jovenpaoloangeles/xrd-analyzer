import { cellConstraint, cellMass, cellVolume, expandAtoms, inverseD2, lorentzPolarization, reciprocalMetric, structureFactor2, uniqueReflections } from './crystal';
import type { CellKey, HKL } from './crystal';
import { levenbergMarquardt } from './lm';
import { combineWidths, pseudoVoigtArea } from './profile';
import { chebyshev, estimateBackground, median, movingAverage, noiseLevel } from './signal';
import type { Cell, Radiation, Structure } from './types';

const RAD = Math.PI / 180;

export interface RietveldOptions {
  backgroundTerms: number;
  refineCell: boolean;
  refineProfile: boolean;
  /** Overall isotropic displacement parameter of each phase. */
  refineB: boolean;
  offset: 'none' | 'zero' | 'displacement';
  /** March–Dollase axis for each phase, or null for a random powder. */
  texture: ([number, number, number] | null)[];
  /** Instrument profile held fixed, so that the remaining broadening gives size and strain. */
  caglioti: { u: number; v: number; w: number } | null;
}

export const defaultRietveldOptions: RietveldOptions = {
  backgroundTerms: 8, refineCell: true, refineProfile: true, refineB: false, offset: 'displacement', texture: [], caglioti: null,
};

export interface RietveldInput {
  x: number[];
  /** Raw intensities: no smoothing and no background subtraction. */
  y: number[];
  structures: Structure[];
  radiation: Radiation;
  options: RietveldOptions;
}

export interface PhaseResult {
  name: string;
  cell: Cell;
  cellErrors: Partial<Record<CellKey, number>>;
  /** Weight fraction in percent, among the refined phases only. */
  weight: number;
  weightError: number;
  b: number;
  bError: number;
  /** March–Dollase coefficient; 1 = random. */
  texture: number | null;
  textureError: number;
  /** Lorentzian size (nm) and microstrain, only with a calibrated instrument profile. */
  size: number | null;
  strain: number | null;
  rBragg: number;
  ticks: { angle: number; hkl: [number, number, number] }[];
}

export interface RietveldResult {
  x: number[];
  observed: number[];
  calculated: number[];
  background: number[];
  phases: PhaseResult[];
  rwp: number;
  rp: number;
  rexp: number;
  gof: number;
  offset: number;
  offsetError: number;
  iterations: number;
  converged: boolean;
  parameters: number;
  warnings: string[];
}

interface Param {
  value: number;
  step: number;
  lower: number;
  upper: number;
  active: boolean;
}

export function refine(input: RietveldInput, onProgress?: (stage: string, rwp: number) => void): RietveldResult {
  const { x, y, structures, radiation, options } = input;
  if (!structures.length) throw new Error('Add at least one phase before refining.');
  if (x.length < 50) throw new Error('At least 50 data points are needed for a refinement.');
  const n = x.length;
  const lambda = radiation.ka1;
  const lines = radiation.ka2 ? [[lambda, 1], [radiation.ka2, radiation.ratio ?? 0.5]] : [[lambda, 1]];
  const total = lines.reduce((s, l) => s + l[1], 0);
  let peak = 0;
  for (const v of y) peak = Math.max(peak, v);
  if (!(peak > 0)) throw new Error('The pattern has no positive intensities.');
  const warnings: string[] = [];
  // Poisson variance from locally averaged counts: using single points would favour the low ones.
  const calm = movingAverage(y, 2);
  const typical = Math.max(median(y), peak * 1e-4);
  const noise2 = noiseLevel(y) ** 2;
  // Scaled or background-stripped data scatter differently from raw counts, so match the variance to the data.
  const counts = noise2 < 2.5 * typical && noise2 > typical / 2.5;
  const gain = counts ? 1 : Math.max(noise2 / typical, 1e-9 * peak);
  const sigma = calm.map((v) => Math.sqrt(gain * Math.max(v, counts ? 1 : typical)));
  if (!counts) warnings.push('The scatter in this pattern does not match raw counts (it may be scaled or processed). Weights were estimated from the noise, so read Rexp and GoF as approximate.');
  const span = x[n - 1] - x[0];
  const terms = Math.max(1, Math.min(20, Math.round(options.backgroundTerms)));
  const basis = x.map((v) => chebyshev((2 * (v - x[0])) / span - 1, terms));

  const phases = structures.map((s, i) => {
    // Generate slightly beyond the range so lines can move in or out while the cell refines.
    const dMin = lambda / (2 * Math.sin(Math.min(178, x[n - 1] + 1) * RAD / 2));
    const dMax = x[0] > 2 ? lambda / (2 * Math.sin(((x[0] - 1) * RAD) / 2)) : Infinity;
    const atoms = expandAtoms(s);
    const metric = reciprocalMetric(s.cell);
    const all = uniqueReflections(s, dMin, dMax).map((r) => {
      const q = inverseD2(metric, r.h, r.k, r.l);
      const f2 = structureFactor2(atoms, r.h, r.k, r.l, q / 4, radiation.anode);
      const lp = lorentzPolarization((2 * Math.asin(Math.min(1, (lambda / 2) * Math.sqrt(q)))) / RAD);
      return { ...r, f2, strength: f2 * r.orbit.length * lp };
    });
    const top = all.reduce((m, r) => Math.max(m, r.strength), 0);
    if (!top) throw new Error(`${s.name} has no reflections in the measured range.`);
    return {
      s, top, constraint: cellConstraint(s), axis: options.texture[i] ?? null,
      hkls: all.filter((r) => r.strength > top * 1e-6),
      zmv: cellMass(atoms) * cellVolume(s.cell),
    };
  });

  // Parameter vector layout
  const params: Param[] = [];
  const add = (value: number, step: number, lower = -Infinity, upper = Infinity) => params.push({ value, step, lower, upper, active: false }) - 1;
  const bgAt = params.length;
  const guess = estimateBackground(x, y, 'snip', 6);
  for (let k = 0; k < terms; k++) add(0, peak * 1e-4);
  const zeroAt = add(0, 1e-3, -1, 1);
  const uAt = add(0, 1e-3, 0, 5);
  const wAt = add(0.01, 1e-4, 1e-5, 2);
  const at = phases.map((p) => ({
    scale: add(0, 1e-4, 0),
    cell: p.constraint.free.map((k) => add(p.s.cell[k], 1e-4, p.s.cell[k] * 0.95, p.s.cell[k] * 1.05)),
    x: add(0.05, 1e-3, 0, 5),
    y: add(0.02, 1e-3, 0, 5),
    b: add(0, 1e-2, -2, 10),
    r: add(1, 1e-3, 0.1, 5),
  }));

  /** Calculated intensity of each line, relative to the phase's strongest starting line. */
  const strengths = (p: (typeof phases)[number], cell: Cell, b: number, r: number) => {
    const m = reciprocalMetric(cell);
    return p.hkls.map((q) => {
      const inv = inverseD2(m, q.h, q.k, q.l);
      const angle = (2 * Math.asin(Math.min(0.99999, (lambda / 2) * Math.sqrt(inv)))) / RAD;
      let i = (q.f2 * q.orbit.length * lorentzPolarization(angle) * Math.exp((-b * inv) / 2)) / p.top;
      if (p.axis && r !== 1) i *= marchDollase(q, p.axis, m, r);
      return { inv, i };
    });
  };

  const addPhase = (v: number[], k: number, out: Float64Array) => {
    const p = phases[k];
    const a = at[k];
    const scale = v[a.scale];
    if (scale === 0) return;
    const cell = p.constraint.apply(a.cell.map((c) => v[c]));
    const list = strengths(p, cell, v[a.b], v[a.r]);
    for (const { inv, i } of list) {
      for (const [wave, share] of lines) {
        const sin = (wave / 2) * Math.sqrt(inv);
        if (sin >= 0.99999) continue;
        const theta = Math.asin(sin);
        const cos = Math.cos(theta);
        const tan = sin / cos;
        const zero = options.offset === 'displacement' ? v[zeroAt] * cos : v[zeroAt];
        const center = (2 * theta) / RAD + zero;
        const cag = options.caglioti;
        const g = cag ? cag.u * tan * tan + cag.v * tan + cag.w : v[uAt] * tan * tan + v[wAt];
        const { fwhm, eta } = combineWidths(Math.sqrt(Math.max(g, 1e-6)), v[a.x] / cos + v[a.y] * tan);
        const height = (scale * i * share) / total / (fwhm * pseudoVoigtArea(eta));
        const reach = Math.max(4 * fwhm, eta * 25 * fwhm);
        let lo = lowerBound(x, center - reach);
        for (; lo < n && x[lo] <= center + reach; lo++) {
          const u = ((x[lo] - center) / fwhm) ** 2;
          out[lo] += height * (eta / (1 + 4 * u) + (u < 9 ? (1 - eta) * Math.exp(-2.772588722 * u) : 0));
        }
      }
    }
  };

  // Phase profiles are cached: most finite-difference steps touch only one phase or only the background.
  const shared = [zeroAt, uAt, wAt];
  const cache = phases.map(() => new Map<string, Float64Array>());
  const profile = (v: number[], k: number) => {
    const a = at[k];
    const key = [...shared, a.scale, ...a.cell, a.x, a.y, a.b, a.r].map((i) => v[i]).join();
    const hit = cache[k].get(key);
    if (hit) return hit;
    const out = new Float64Array(n);
    addPhase(v, k, out);
    if (cache[k].size > 3) cache[k].delete(cache[k].keys().next().value!);
    cache[k].set(key, out);
    return out;
  };
  const backgroundOf = (v: number[], i: number) => {
    let s = 0;
    const row = basis[i];
    for (let t = 0; t < terms; t++) s += v[bgAt + t] * row[t];
    return s;
  };
  const model = (v: number[], out: Float64Array) => {
    const parts = phases.map((_, k) => profile(v, k));
    for (let i = 0; i < n; i++) {
      let s = backgroundOf(v, i);
      for (const part of parts) s += part[i];
      out[i] = s;
    }
  };
  let sumW = 0;
  for (let i = 0; i < n; i++) sumW += (y[i] / sigma[i]) ** 2;

  let errors = params.map(() => 0);
  let iterations = 0;
  let converged = false;
  let chi2 = 0;
  const run = (stage: string, activate: number[], maxIterations: number) => {
    activate.forEach((i) => (params[i].active = true));
    const active = params.flatMap((p, i) => (p.active ? [i] : []));
    const full = (q: number[]) => {
      const v = params.map((p) => p.value);
      active.forEach((i, k) => (v[i] = q[k]));
      return v;
    };
    const fit = levenbergMarquardt(
      (q, out) => {
        model(full(q), out);
        for (let i = 0; i < n; i++) out[i] = (y[i] - out[i]) / sigma[i];
      },
      n,
      active.map((i) => params[i].value),
      {
        lower: active.map((i) => params[i].lower),
        upper: active.map((i) => params[i].upper),
        steps: active.map((i) => params[i].step),
        maxIterations,
        tolerance: 1e-6,
        onIteration: (_, c) => onProgress?.(stage, Math.sqrt(c / sumW)),
      }
    );
    active.forEach((i, k) => (params[i].value = fit.params[k]));
    errors = params.map(() => 0);
    active.forEach((i, k) => (errors[i] = fit.errors[k]));
    iterations += fit.iterations;
    converged = fit.converged;
    chi2 = fit.chi2;
  };

  // Starting background and scales
  const range = Array.from({ length: terms }, (_, k) => bgAt + k);
  {
    const step = Math.max(1, Math.floor(n / 400));
    const idx = Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step);
    const f = levenbergMarquardt(
      (q, out) => idx.forEach((i, j) => (out[j] = (guess[i] - q.reduce((s, c, k) => s + c * basis[i][k], 0)) / sigma[i])),
      idx.length, range.map(() => 0), { steps: range.map(() => peak * 1e-4), maxIterations: 10 }
    );
    range.forEach((i, k) => (params[i].value = f.params[k]));
    let excess = 0;
    for (let i = 1; i < n; i++) excess += Math.max(0, y[i] - guess[i]) * (x[i] - x[i - 1]);
    phases.forEach((p, k) => {
      const sum = strengths(p, p.s.cell, 0, 1).reduce((s, q) => s + q.i, 0);
      params[at[k].scale].value = excess / phases.length / sum;
      params[at[k].scale].step = Math.max(1e-9, (excess / phases.length / sum) * 1e-3);
    });
  }

  run('Scale and background', [...range, ...at.map((a) => a.scale)], 8);
  // Start wide so that calculated lines overlap the measured ones while the cell moves.
  const cells = options.refineCell ? at.flatMap((a) => a.cell) : [];
  const zero = options.offset === 'none' ? [] : [zeroAt];
  if (cells.length || zero.length) {
    const saved = at.map((a) => params[a.x].value);
    at.forEach((a) => (params[a.x].value = 0.3));
    run('Cell and offset', zero.length ? zero : cells, 15);
    if (cells.length && zero.length) run('Cell and offset', cells, 15);
    at.forEach((a, i) => (params[a.x].value = saved[i]));
  }
  if (options.refineProfile) {
    run('Peak widths', at.map((a) => a.x), 15);
    run('Peak widths', [...at.map((a) => a.y), ...(options.caglioti ? [] : [wAt])], 15);
  }
  const textured = at.flatMap((a, i) => (phases[i].axis ? [a.r] : []));
  if (textured.length) {
    // r = 1 is a stationary point for cubic phases, so try both sides and keep the better one.
    const before = params.map((p) => p.value);
    const attempts = [0.7, 1.4].map((r) => {
      params.forEach((p, i) => (p.value = textured.includes(i) ? r : before[i]));
      run('Preferred orientation', textured, 15);
      return { chi2, values: params.map((p) => p.value) };
    });
    const best = attempts[0].chi2 <= attempts[1].chi2 ? attempts[0] : attempts[1];
    params.forEach((p, i) => (p.value = best.values[i]));
    // Back at r = 1 there is no texture to refine, and its zero gradient would stall the final cycles.
    textured.filter((i) => Math.abs(params[i].value - 1) < 0.02).forEach((i) => Object.assign(params[i], { value: 1, active: false }));
  }
  if (options.refineB) run('Displacement', at.map((a) => a.b), 15);
  run('Final cycles', options.refineProfile && !options.caglioti ? [uAt] : [], 40);

  const v = params.map((p) => p.value);
  const calc = new Float64Array(n);
  model(v, calc);
  const background = x.map((_, i) => backgroundOf(v, i));
  const free = params.filter((p) => p.active).length;
  const parts = phases.map((_, k) => profile(v, k));
  const shares = phases.map((p, k) => {
    const cell = p.constraint.apply(at[k].cell.map((c) => v[c]));
    const zmv = (p.zmv * cellVolume(cell)) / cellVolume(p.s.cell);
    return { cell, mass: (v[at[k].scale] / p.top) * zmv, error: (errors[at[k].scale] / p.top) * zmv };
  });
  const mass = shares.reduce((s, q) => s + q.mass, 0);

  const results = phases.map((p, k): PhaseResult => {
    const a = at[k];
    const { cell } = shares[k];
    const m = reciprocalMetric(cell);
    const w = mass > 0 ? shares[k].mass / mass : 0;
    const others = shares.reduce((s, q, j) => (j === k ? s : s + q.error ** 2), 0);
    // Integrated-intensity residual, sharing observed counts in proportion to the model.
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const part = parts[k][i];
      const net = calc[i] - background[i];
      if (part > 0 && net > 1e-9) {
        const obs = (part * (y[i] - background[i])) / net;
        num += Math.abs(obs - part);
        den += Math.abs(obs);
      }
    }
    return {
      name: p.s.name,
      cell,
      cellErrors: Object.fromEntries(p.constraint.free.map((key, i) => [key, errors[a.cell[i]]])),
      weight: 100 * w,
      weightError: mass > 0 ? (100 * Math.hypot((1 - w) * shares[k].error, w * Math.sqrt(others))) / mass : 0,
      b: v[a.b],
      bError: errors[a.b],
      texture: p.axis ? v[a.r] : null,
      textureError: errors[a.r],
      size: options.caglioti && v[a.x] > 1e-4 ? (0.9 * lambda) / (v[a.x] * RAD) / 10 : null,
      strain: options.caglioti ? (v[a.y] * RAD) / 4 : null,
      rBragg: den ? num / den : 0,
      ticks: p.hkls
        .map((q) => {
          const s = Math.min(1, (lambda / 2) * Math.sqrt(inverseD2(m, q.h, q.k, q.l)));
          const t = Math.asin(s);
          const z = options.offset === 'displacement' ? v[zeroAt] * Math.cos(t) : v[zeroAt];
          return { angle: (2 * t) / RAD + z, hkl: [q.h, q.k, q.l] as [number, number, number], s: q.strength };
        })
        .filter((t) => t.angle >= x[0] && t.angle <= x[n - 1] && t.s > p.top * 1e-3)
        .sort((q, r) => q.angle - r.angle)
        .map(({ angle, hkl }) => ({ angle, hkl })),
    };
  });

  const rwp = Math.sqrt(chi2 / sumW);
  const rexp = Math.sqrt(Math.max(1, n - free) / sumW);
  let rpNum = 0;
  let rpDen = 0;
  for (let i = 0; i < n; i++) {
    rpNum += Math.abs(y[i] - calc[i]);
    rpDen += Math.abs(y[i]);
  }
  params.forEach((p, i) => {
    if (p.active && cells.includes(i) && (p.value <= p.lower || p.value >= p.upper))
      warnings.push('A cell length ran into its ±5 % limit: the phase or its starting cell is probably wrong.');
  });
  results.forEach((r) => {
    if (!(r.weight > 0)) warnings.push(`${r.name} refined to zero: it does not appear to be present.`);
  });
  if (!converged) warnings.push('The refinement stopped before it converged.');
  return {
    x, observed: y, calculated: [...calc], background, phases: results,
    rwp, rexp, gof: rwp / rexp, rp: rpNum / rpDen,
    offset: v[zeroAt], offsetError: errors[zeroAt], iterations, converged, parameters: free, warnings: [...new Set(warnings)],
  };
}

function lowerBound(a: number[], v: number) {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] < v) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** Correction averaged over the equivalent reflections. */
function marchDollase(q: HKL, axis: [number, number, number], m: number[], r: number) {
  const [u, v, w] = axis;
  const na = inverseD2(m, u, v, w);
  const nh = inverseD2(m, q.h, q.k, q.l);
  let s = 0;
  for (const [h, k, l] of q.orbit) {
    const dot = m[0] * h * u + m[1] * k * v + m[2] * l * w + (m[3] * (k * w + l * v) + m[4] * (h * w + l * u) + m[5] * (h * v + k * u)) / 2;
    const c2 = Math.min(1, (dot * dot) / (na * nh));
    s += (r * r * c2 + (1 - c2) / r) ** -1.5;
  }
  return s / q.orbit.length;
}
