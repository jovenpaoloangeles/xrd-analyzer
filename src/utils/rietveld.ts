import type { CrystalStructure } from '../types';
import { KALPHA2_STRENGTH, KALPHA2_WAVELENGTH } from './kAlpha';
import { solveDense } from './signal';
import { type System, inverseSquare, lorentzPolarization, reciprocalMetric, reflectionsOf, systemOf } from './xrdSimulator';

/*
 * Rietveld refinement of one phase. The whole pattern is calculated as
 *
 *   y(2θ) = scale · Σ |F|²·LP·exp(−2B·s²)·profile(2θ − 2θ_hkl − zero) + background
 *
 * and fitted by weighted least squares to what was measured. Refined: scale, cell,
 * zero shift, peak width (H² = U·tan²θ + W), peak shape, overall vibration B and a
 * background of six Chebyshev terms. Atom positions stay as in the CIF file. There
 * is no correction for preferred orientation, absorption or surface roughness.
 */

const RAD = Math.PI / 180;
const BACKGROUND_TERMS = 6;
/** A peak is drawn this many widths to each side. */
const REACH = 25;
const MIN_POINTS = 50;

export interface RefinementInput {
  /** 2θ in degrees, ascending. */
  angles: number[];
  /** What to fit; may have its background subtracted. */
  observed: number[];
  /** As measured, to know how noisy each point is. */
  counts: number[];
  structure: CrystalStructure;
  wavelength: number;
  kAlpha2: boolean;
}

export interface RefinementResult {
  calculatedIntensity: number[];
  refinedStructure: CrystalStructure;
  /** One standard error of each cell number that was refined, scaled by the quality of the fit. */
  cellErrors: Partial<Record<'a' | 'b' | 'c' | 'alpha' | 'beta' | 'gamma', number>>;
  rwp: number;
  /** The best Rwp that counting noise allows. */
  rexp: number;
  zero: number;
  /** Peak width in degrees in the middle of the range. */
  width: number;
  vibration: number;
  warnings: string[];
}

type CellKey = 'a' | 'b' | 'c' | 'alpha' | 'beta' | 'gamma';
/** The numbers that change, and the ones that must follow them. */
const FREE_CELL: Record<System, { free: CellKey[]; tied: Partial<Record<CellKey, CellKey>> }> = {
  cubic: { free: ['a'], tied: { b: 'a', c: 'a' } },
  tetragonal: { free: ['a', 'c'], tied: { b: 'a' } },
  hexagonal: { free: ['a', 'c'], tied: { b: 'a' } },
  rhombohedral: { free: ['a', 'alpha'], tied: { b: 'a', c: 'a', beta: 'alpha', gamma: 'alpha' } },
  orthorhombic: { free: ['a', 'b', 'c'], tied: {} },
  monoclinic: { free: ['a', 'b', 'c', 'beta'], tied: {} },
  triclinic: { free: ['a', 'b', 'c', 'alpha', 'beta', 'gamma'], tied: {} },
};

export function refine(input: RefinementInput): RefinementResult {
  const { angles: x, observed, counts, structure, wavelength, kAlpha2 } = input;
  const n = x.length;
  if (n < MIN_POINTS) throw new Error(`The pattern has ${n} points, and a refinement needs at least ${MIN_POINTS}.`);
  if (!(wavelength > 0)) throw new Error('The wavelength must be above zero.');

  const system = systemOf(structure);
  const { free, tied } = FREE_CELL[system];
  const cellWith = (values: readonly number[]): CrystalStructure => {
    const cell = { ...structure };
    free.forEach((key, i) => (cell[key] = values[i]));
    for (const [key, from] of Object.entries(tied) as [CellKey, CellKey][]) cell[key] = cell[from];
    return cell;
  };

  // A little past the end, so that lines can move in from outside.
  const last = Math.min(179, x[n - 1] + 2);
  const lines = reflectionsOf(structure, wavelength / (2 * Math.sin((last / 2) * RAD)));
  if (lines.length === 0) throw new Error('This structure gives no lines in the range of the pattern. Check the wavelength.');
  if (lines.length > 4000) throw new Error('This structure gives too many lines in this range. Refine a smaller range of angles.');

  // Counting noise: the variance of a count is the count itself. Files with their
  // background taken off have points near zero, which must not rule the whole fit.
  const typical = counts.reduce((sum, v) => sum + Math.max(0, v), 0) / n;
  const highest = counts.reduce((m, v) => Math.max(m, v), 0);
  const floor = Math.max(typical * 0.05, highest * 1e-3, 1e-9);
  const weights = counts.map((v) => 1 / Math.max(v, floor));
  const sumWeighted = observed.reduce((s, v, i) => s + weights[i] * v * v, 0);
  if (!(sumWeighted > 0)) throw new Error('The pattern has no intensity to fit.');

  const chebyshev = Array.from({ length: BACKGROUND_TERMS }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    const t = (2 * (x[i] - x[0])) / (x[n - 1] - x[0]) - 1;
    for (let k = 0; k < BACKGROUND_TERMS; k++) chebyshev[k][i] = Math.cos(k * Math.acos(Math.max(-1, Math.min(1, t))));
  }
  const strongest = lines.reduce((m, r) => Math.max(m, r.strength), 0);

  const step = (x[n - 1] - x[0]) / (n - 1);
  const firstAt = (value: number) => {
    let low = 0;
    let high = n;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (x[mid] < value) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  // Searched parameters: the free cell numbers, then zero, ln W, U, eta, B.
  const c = free.length;
  const [ZERO, WIDTH, FLARE, SHAPE, SHAKE] = [c, c + 1, c + 2, c + 3, c + 4];
  /** Peaks alone, for scale 1. */
  const peaksFor = (p: readonly number[]): Float64Array => {
    const out = new Float64Array(n);
    const metric = reciprocalMetric(cellWith(p));
    const eta = p[SHAPE];
    const add = (sine: number, share: number) => {
      if (sine >= 1) return;
      const theta = Math.asin(sine);
      const twoTheta = (2 * theta) / RAD;
      const at = twoTheta + p[ZERO];
      const width = Math.max(step, Math.sqrt(Math.max(0, p[FLARE] * Math.tan(theta) ** 2 + Math.exp(p[WIDTH]))));
      if (at < x[0] - REACH * width || at > x[n - 1] + REACH * width) return;
      const area = share * lorentzPolarization(twoTheta) * Math.exp((-2 * p[SHAKE] * sine * sine) / (wavelength * wavelength));
      const height = area / (width * (eta * (Math.PI / 2) + (1 - eta) * 1.0644670194));
      for (let i = firstAt(at - REACH * width); i < n && x[i] <= at + REACH * width; i++) {
        const u = (x[i] - at) / width;
        const u2 = u * u;
        out[i] += height * (eta / (1 + 4 * u2) + (u2 < 9 ? (1 - eta) * Math.exp(-2.7725887222 * u2) : 0));
      }
    };
    for (const line of lines) {
      const sine = (wavelength / 2) * Math.sqrt(inverseSquare(metric, line.form));
      add(sine, line.strength / strongest);
      if (kAlpha2) add(sine * KALPHA2_WAVELENGTH, (KALPHA2_STRENGTH * line.strength) / strongest);
    }
    return out;
  };

  /** Scale and background follow directly from the peaks, by one linear fit. */
  const complete = (p: readonly number[]) => {
    const parts = [peaksFor(p), ...chebyshev];
    const matrix = parts.map((a, i) => parts.map((b, j) => (j > i ? 0 : a.reduce((s, v, k) => s + weights[k] * v * b[k], 0))));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) matrix[i][j] = matrix[j][i];
    const right = parts.map((a) => a.reduce((s, v, k) => s + weights[k] * v * observed[k], 0));
    // Without peaks in range, or with a negative scale, only the background is left.
    let factors = matrix[0][0] > 0 ? solveDense(matrix, right) : null;
    if (!factors || factors[0] < 0) factors = [0, ...(solveDense(matrix.slice(1).map((r) => r.slice(1)), right.slice(1)) ?? chebyshev.map(() => 0))];
    const curve = new Float64Array(n);
    parts.forEach((part, k) => part.forEach((v, i) => (curve[i] += factors[k] * v)));
    let cost = 0;
    for (let i = 0; i < n; i++) cost += weights[i] * (observed[i] - curve[i]) ** 2;
    return { curve, cost, scale: factors[0] };
  };

  const low = [...free.map((k) => structure[k] * 0.95), -1, Math.log((0.5 * step) ** 2), 0, 0, -1];
  const high = [...free.map((k) => structure[k] * 1.05), 1, Math.log(9), 10, 1, 15];
  const cell0 = free.map((k) => structure[k]);
  const lengths = free.map((k) => k.length === 1);

  // Peaks are narrow, so a cell that is 1% off may not overlap with any of them.
  // Try cells from 3% smaller to 3% larger with wide peaks, then with narrower ones.
  let best = { p: [...cell0, 0, Math.log(0.25), 0, 0.5, 0], cost: Infinity };
  let reach = 0.03;
  let center = 1;
  for (const width of [0.6, 0.25]) {
    const tries = 41;
    let round = { p: best.p, cost: Infinity };
    let stretch = center;
    for (let i = 0; i < tries; i++) {
      const factor = center * (1 + reach * ((2 * i) / (tries - 1) - 1));
      const p = [...cell0.map((v, k) => (lengths[k] ? v * factor : v)), 0, Math.log(width * width), 0, 0.5, 0];
      const { cost } = complete(p);
      if (cost < round.cost) {
        round = { p, cost };
        stretch = factor;
      }
    }
    best = round;
    center = stretch;
    reach = 0.004;
  }

  let p = best.p;
  let now = complete(p);
  const slopesAt = (at: readonly number[], active: readonly number[]) =>
    active.map((a) => {
      const size = a < c ? at[a] * 2e-6 : a === ZERO ? 1e-4 : 1e-3;
      const up = [...at];
      const down = [...at];
      up[a] = Math.min(high[a], at[a] + size);
      down[a] = Math.max(low[a], at[a] - size);
      const above = complete(up).curve;
      const below = complete(down).curve;
      return above.map((v, i) => (v - below[i]) / (up[a] - down[a] || 1));
    });
  const all = p.map((_, i) => i);
  // Position and width first. The rest only means something once the peaks overlap.
  for (const active of [[...all.slice(0, c), WIDTH], all]) {
    let damping = 1e-2;
    for (let pass = 0; pass < 40; pass++) {
      const slopes = slopesAt(p, active);
      const gradient = slopes.map((s) => s.reduce((sum, v, i) => sum + weights[i] * v * (observed[i] - now.curve[i]), 0));
      const loose = active.map((_, k) => k).filter((k) => gradient[k] !== 0 && !((p[active[k]] <= low[active[k]] && gradient[k] < 0) || (p[active[k]] >= high[active[k]] && gradient[k] > 0)));
      const matrix = loose.map((a) => loose.map((b) => slopes[a].reduce((sum, v, i) => sum + weights[i] * v * slopes[b][i], 0)));
      let gain = 0;
      while (damping < 1e8 && loose.length > 0) {
        const move = solveDense(matrix.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damping) : v))), loose.map((k) => gradient[k]));
        const next = [...p];
        loose.forEach((k, i) => (next[active[k]] = Math.min(high[active[k]], Math.max(low[active[k]], p[active[k]] + (move?.[i] ?? 0)))));
        const tried = complete(next);
        if (tried.cost < now.cost) {
          gain = 1 - tried.cost / now.cost;
          p = next;
          now = tried;
          damping = Math.max(1e-9, damping / 8);
          break;
        }
        damping *= 6;
      }
      if (gain < 1e-7) break;
    }
  }

  const rwp = Math.sqrt(now.cost / sumWeighted);
  const rexp = Math.sqrt(Math.max(1, n - all.length - BACKGROUND_TERMS - 1) / sumWeighted);
  const slopes = slopesAt(p, all);
  const inside = all.filter((a) => p[a] > low[a] && p[a] < high[a] && slopes[a].some((v) => v !== 0));
  const matrix = inside.map((a) => inside.map((b) => slopes[a].reduce((sum, v, i) => sum + weights[i] * v * slopes[b][i], 0)));
  const variance = now.cost / Math.max(1, n - all.length - BACKGROUND_TERMS - 1);
  const errorOf = (a: number) => {
    const k = inside.indexOf(a);
    const column = k < 0 ? null : solveDense(matrix, inside.map((_, i) => (i === k ? variance : 0)));
    return column && column[k] > 0 ? Math.sqrt(column[k]) : NaN;
  };
  const cellErrors: RefinementResult['cellErrors'] = {};
  free.forEach((key, i) => (cellErrors[key] = errorOf(i)));
  for (const [key, from] of Object.entries(tied) as [CellKey, CellKey][]) cellErrors[key] = cellErrors[from];

  const middle = Math.tan(((x[0] + x[n - 1]) / 4) * RAD) ** 2;
  const warnings: string[] = [];
  if (now.scale <= 0) warnings.push('No amount of this structure improves the fit. It is probably not the material in the pattern.');
  else if (rwp > 0.3) warnings.push('The calculated pattern does not match the measured one. Look at the chart: if the lines are in the right places but have the wrong heights, the grains may lie in one direction, as in foils and pressed powders, and the cell can still be right. If the places are wrong, this is not the material, or the wavelength is off.');
  if (free.some((_, i) => p[i] <= low[i] || p[i] >= high[i])) warnings.push('The cell ran into the limit of 5% from the file. Check the structure and the wavelength.');
  if (!structure.symmetry?.length && structure.spaceGroup && !/^P\s*1$/i.test(structure.spaceGroup.trim())) {
    warnings.push(`The file names the space group ${structure.spaceGroup} but does not list its symmetry operations, so only the atoms it lists were used. If some are missing, the intensities are wrong. Export the CIF again with the operations.`);
  }

  return {
    calculatedIntensity: Array.from(now.curve),
    refinedStructure: cellWith(p),
    cellErrors,
    rwp,
    rexp,
    zero: p[ZERO],
    width: Math.max(step, Math.sqrt(Math.max(0, p[FLARE] * middle + Math.exp(p[WIDTH])))),
    vibration: p[SHAKE],
    warnings,
  };
}
