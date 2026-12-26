import { levenbergMarquardt } from './lm';
import { pseudoVoigt, pseudoVoigtArea } from './profile';
import { dFromAngle, ka2Angle } from './radiation';
import { maxOf, median, medianStep, noiseLevel, savitzkyGolay } from './signal';
import type { Params, Peak, Radiation } from './types';

interface Candidate {
  index: number;
  height: number;
  fwhm: number;
}

/** Height above the higher of the two lowest saddles separating a peak from taller ground. */
function prominence(y: number[], i: number) {
  let left = y[i];
  let right = y[i];
  for (let k = i - 1; k >= 0 && y[k] <= y[i]; k--) if (y[k] < left) left = y[k];
  for (let k = i + 1; k < y.length && y[k] <= y[i]; k++) if (y[k] < right) right = y[k];
  return y[i] - Math.max(left, right);
}

/** Full width at half of `drop` below the top, by linear interpolation on each side. */
function halfWidth(x: number[], y: number[], i: number, drop: number) {
  const level = y[i] - drop / 2;
  const side = (dir: 1 | -1) => {
    let k = i;
    while (k + dir >= 0 && k + dir < y.length && y[k + dir] > level) k += dir;
    const n = k + dir;
    if (n < 0 || n >= y.length) return Infinity;
    const t = (y[k] - level) / (y[k] - y[n] || 1);
    return Math.abs(x[k] + t * (x[n] - x[k]) - x[i]);
  };
  const a = side(-1);
  const b = side(1);
  // On a shoulder one side never drops far enough, so mirror the narrower one.
  return 2 * Math.min(a, b) * (Math.max(a, b) < 2 * Math.min(a, b) ? (a + b) / (2 * Math.min(a, b)) : 1);
}

export function detectPeaks(x: number[], net: number[], raw: number[], params: Params['peaks']): Candidate[] {
  if (x.length < 3) return [];
  const step = medianStep(x);
  const window = Math.min(21, 2 * Math.round(0.06 / step) + 1);
  const smooth = window >= 5 && net.length > window;
  const y = smooth ? savitzkyGolay(net, window, 2) : net;
  const top = maxOf(y);
  if (!(top > 0)) return [];
  // Quadratic smoothing over w points keeps about √(2.25 / w) of the noise.
  const sigma = noiseLevel(raw) * (smooth ? Math.sqrt(2.25 / window) : 1);
  const level = Math.max(median(raw), 1e-12);
  const found: (Candidate & { p: number })[] = [];
  for (let i = 1; i < y.length - 1; i++) {
    if (!(y[i] > y[i - 1] && y[i] >= y[i + 1])) continue;
    if (y[i] < (params.minHeight / 100) * top) continue;
    const p = prominence(y, i);
    // Counting noise grows with the square root of the signal.
    const local = sigma * Math.sqrt(Math.max(1, raw[i] / level));
    // Prominence is measured from the lowest dip nearby, which noise alone pushes about 2.5σ below the baseline.
    if (p < (params.snr + 2.5) * local || p < 0.002 * top) continue;
    found.push({ index: i, height: y[i], fwhm: halfWidth(x, y, i, p), p });
  }
  found.sort((a, b) => b.height - a.height);
  const kept: typeof found = [];
  for (const c of found) {
    if (kept.every((k) => Math.abs(x[k.index] - x[c.index]) >= params.minDistance)) kept.push(c);
  }
  return kept
    .map(({ index, height, fwhm }) => ({ index, height, fwhm: Math.max(step, Math.min(fwhm, 5)) }))
    .sort((a, b) => a.index - b.index);
}

/** Remove detected maxima that are only the Kα2 partner of a stronger line. */
function dropKa2(c: Candidate[], x: number[], r: Radiation): Candidate[] {
  if (!r.ka2) return c;
  return c.filter((p) => {
    return !c.some((q) => {
      if (q.index >= p.index) return false;
      const split = ka2Angle(x[q.index], r) - x[q.index];
      const ratio = p.height / q.height;
      return Math.abs(x[p.index] - x[q.index] - split) < Math.max(0.25 * split, 0.03) && ratio > 0.25 && ratio < 0.85;
    });
  });
}

const MAX_GROUP = 6;

/** Fit every detected peak with a pseudo-Voigt; overlapping peaks share one region and one fit. */
export function fitPeaks(x: number[], net: number[], raw: number[], radiation: Radiation, params: Params['peaks']) {
  const useKa2 = params.stripKa2 && !!radiation.ka2;
  let candidates = detectPeaks(x, net, raw, params);
  if (useKa2) candidates = dropKa2(candidates, x, radiation);
  const ratio = radiation.ratio ?? 0.5;
  const shape = (v: number, center: number, fwhm: number, eta: number, second: number) =>
    pseudoVoigt(v - center, fwhm, eta) + (useKa2 ? ratio * pseudoVoigt(v - second, fwhm, eta) : 0);

  const groups: Candidate[][] = [];
  for (const c of candidates) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    if (last && g.length < MAX_GROUP && x[c.index] - x[last.index] < 2.5 * (c.fwhm + last.fwhm)) g.push(c);
    else groups.push([c]);
  }

  const curve = new Array<number>(x.length).fill(NaN);
  const step = medianStep(x);
  const noise = noiseLevel(raw);
  const floor = Math.max(noise * noise, maxOf(raw.map(Math.abs)) * 1e-6, 1e-12);
  const level = Math.max(median(raw), 1e-12);
  const peaks: Peak[] = [];

  groups.forEach((group, gi) => {
    const first = group[0];
    const last = group[group.length - 1];
    const extra = useKa2 ? ka2Angle(x[last.index], radiation) - x[last.index] : 0;
    let lo = x[first.index] - 4 * first.fwhm;
    let hi = x[last.index] + 4 * last.fwhm + extra;
    // Do not run into a neighbouring region.
    const before = groups[gi - 1]?.[groups[gi - 1].length - 1];
    const after = groups[gi + 1]?.[0];
    if (before) lo = Math.max(lo, (x[before.index] + x[first.index]) / 2);
    if (after) hi = Math.min(hi, (x[after.index] + x[last.index]) / 2);
    let from = first.index;
    let to = last.index;
    while (from > 0 && x[from - 1] >= lo) from--;
    while (to < x.length - 1 && x[to + 1] <= hi) to++;
    const n = to - from + 1;
    const size = group.length * 4 + 2;
    const mid = (x[from] + x[to]) / 2;

    const estimate = (c: Candidate): Peak => ({
      angle: x[c.index],
      height: c.height,
      fwhm: c.fwhm,
      eta: 0.5,
      area: c.height * c.fwhm * pseudoVoigtArea(0.5),
      d: dFromAngle(x[c.index], radiation.ka1),
      relative: 0,
      fitted: false,
    });
    if (n < size + 2) {
      peaks.push(...group.map(estimate));
      return;
    }

    const model = (p: number[], v: number, seconds: number[]) => {
      let s = p[0] + p[1] * (v - mid);
      for (let k = 0; k < group.length; k++) {
        const o = 2 + 4 * k;
        s += p[o + 1] * shape(v, p[o], p[o + 2], p[o + 3], seconds[k]);
      }
      return s;
    };
    const seconds = (p: number[]) => group.map((_, k) => (useKa2 ? ka2Angle(p[2 + 4 * k], radiation) : 0));
    const sigma = Float64Array.from({ length: n }, (_, i) => Math.sqrt(floor * Math.max(1, raw[from + i] / level)));
    const top = Math.max(...group.map((c) => c.height));
    const initial = [0, 0, ...group.flatMap((c) => [x[c.index], c.height, c.fwhm, 0.5])];
    const lower = [-top, -Infinity, ...group.flatMap((c) => [x[c.index] - Math.max(c.fwhm, 2 * step), 0, step * 0.5, 0])];
    const upper = [top, Infinity, ...group.flatMap((c) => [x[c.index] + Math.max(c.fwhm, 2 * step), c.height * 5, Math.max(c.fwhm * 5, step * 6), 1])];
    const steps = [top * 1e-4, top * 1e-4, ...group.flatMap((c) => [c.fwhm * 1e-3, c.height * 1e-4, c.fwhm * 1e-3, 1e-3])];
    const fit = levenbergMarquardt(
      (p, out) => {
        const s = seconds(p);
        for (let i = 0; i < n; i++) out[i] = (net[from + i] - model(p, x[from + i], s)) / sigma[i];
      },
      n,
      initial,
      { lower, upper, steps, maxIterations: 50 }
    );
    const p = fit.params;
    const s = seconds(p);
    let ss = 0;
    let st = 0;
    let mean = 0;
    for (let i = from; i <= to; i++) mean += net[i] / n;
    for (let i = from; i <= to; i++) {
      const m = model(p, x[i], s);
      ss += (net[i] - m) ** 2;
      st += (net[i] - mean) ** 2;
      curve[i] = m;
    }
    const r2 = st > 0 ? 1 - ss / st : 0;
    group.forEach((c, k) => {
      const o = 2 + 4 * k;
      const [angle, height, fwhm, eta] = p.slice(o, o + 4);
      const e = fit.errors.slice(o, o + 4);
      const stuck = fwhm <= lower[o + 2] * 1.001 || fwhm >= upper[o + 2] * 0.999 || angle <= lower[o] || angle >= upper[o];
      if (stuck || !(height > 0)) {
        peaks.push({ ...estimate(c), r2 });
        return;
      }
      const area = height * fwhm * pseudoVoigtArea(eta);
      peaks.push({
        angle, height, fwhm, eta, area, r2,
        angleError: e[0], heightError: e[1], fwhmError: e[2],
        areaError: area * Math.hypot(e[1] / height, e[2] / fwhm),
        d: dFromAngle(angle, radiation.ka1),
        relative: 0,
        fitted: true,
      });
    });
  });

  const strongest = Math.max(...peaks.map((p) => p.height), 1e-12);
  peaks.forEach((p) => (p.relative = (100 * p.height) / strongest));
  return { peaks: peaks.sort((a, b) => a.angle - b.angle), curve };
}
