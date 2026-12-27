// The same fit as in Raman Analyzer (src/lib/fit.ts), where it is checked against SciPy,
// with one addition: each peak can carry a Kα2 companion.
import { noiseLevel, savitzkyGolay } from './signal';

export type Shape = 'lorentzian' | 'gaussian' | 'voigt';

/** Widest peak the fit may give, in degrees. */
const MAX_WIDTH = 12;

/** Where the Kα2 companion of a peak lies, as a distance from it, and how strong it is. */
export interface Companion {
  distance: (center: number) => number;
  ratio: number;
}

export interface Peak {
  center: number;
  height: number;
  /** Full width at half maximum. */
  fwhm: number;
  /** Share of Lorentzian: 1 is pure Lorentzian, 0 is pure Gaussian. */
  eta: number;
  /** Where the peak was first found or placed. Stays the same when the fit moves the peak. */
  seed?: number;
}

export interface FittedPeak extends Peak {
  seed: number;
  area: number;
  /** One standard error, from the fit alone. NaN when it could not be found. */
  errors: { center: number; height: number; fwhm: number; area: number };
  /** Set when a number ran into its limit, so the peak should not be trusted. */
  doubtful: boolean;
}

export interface Fit {
  peaks: FittedPeak[];
  curve: number[];
  rSquared: number;
}

const LN2 = Math.LN2;
const LORENTZ_AREA = Math.PI / 2;
const GAUSS_AREA = Math.sqrt(Math.PI / LN2) / 2;

export function peakValue(peak: Peak, x: number): number {
  const u = (x - peak.center) / peak.fwhm;
  return peak.height * (peak.eta / (1 + 4 * u * u) + (1 - peak.eta) * Math.exp(-4 * LN2 * u * u));
}

const areaFactor = (eta: number) => eta * LORENTZ_AREA + (1 - eta) * GAUSS_AREA;
export const peakArea = (peak: Peak) => peak.height * peak.fwhm * areaFactor(peak.eta);

const startEta = (shape: Shape) => (shape === 'lorentzian' ? 1 : shape === 'gaussian' ? 0 : 0.5);

/** Index of the point closest to `target` in an ascending list. */
export function nearestIndex(x: readonly number[], target: number): number {
  let low = 0;
  let high = x.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (x[mid] <= target) low = mid;
    else high = mid;
  }
  return target - x[low] <= x[high] - target ? low : high;
}

/** First guess for a peak near `center`: walk down both sides to half height. */
export function guessPeak(x: readonly number[], y: readonly number[], center: number, shape: Shape): Peak {
  const i = nearestIndex(x, center);
  const height = Math.max(y[i], 1e-9);
  let left = i;
  while (left > 0 && y[left] > height / 2 && y[left] <= height * 1.2) left--;
  let right = i;
  while (right < x.length - 1 && y[right] > height / 2 && y[right] <= height * 1.2) right++;
  const step = (x[x.length - 1] - x[0]) / (x.length - 1);
  // The nearer side is the one less likely to have run into a neighbour.
  const half = Math.min(x[i] - x[left] || Infinity, x[right] - x[i] || Infinity);
  return { center: x[i], height, fwhm: Math.min(MAX_WIDTH / 2, Math.max(2 * step, Number.isFinite(half) ? 2 * half : 4 * step)), eta: startEta(shape), seed: center };
}

/** The strongest are kept when there are more. */
export const MAX_PEAKS = 40;

/** Peaks standing at least `minSnr` times the noise above the ground around them. */
export function findPeaks(x: readonly number[], y: readonly number[], minSnr: number, limit = MAX_PEAKS): { center: number; prominence: number }[] {
  const noise = noiseLevel(y);
  const s = savitzkyGolay(y, 9, 2);
  const top = s.reduce((a, b) => Math.max(a, b), 0);
  const needed = Math.max(minSnr * noise, top * 1e-4);
  if (!(needed > 0)) return [];

  const found: { center: number; prominence: number }[] = [];
  for (let i = 2; i < s.length - 2; i++) {
    if (!(s[i] > s[i - 1] && s[i] >= s[i + 1]) || s[i] < needed) continue;
    let leftLow = s[i];
    for (let k = i - 1; k >= 0 && s[k] <= s[i]; k--) leftLow = Math.min(leftLow, s[k]);
    let rightLow = s[i];
    for (let k = i + 1; k < s.length && s[k] <= s[i]; k++) rightLow = Math.min(rightLow, s[k]);
    const prominence = s[i] - Math.max(leftLow, rightLow);
    if (prominence >= needed) found.push({ center: x[i], prominence });
  }
  return found
    .sort((a, b) => b.prominence - a.prominence)
    .slice(0, limit)
    .sort((a, b) => a.center - b.center);
}

/** Cholesky factor of a symmetric positive matrix, stored by row; null when it is not positive. */
function cholesky(a: Float64Array, n: number): Float64Array | null {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i * n + j];
      for (let k = 0; k < j; k++) sum -= l[i * n + k] * l[j * n + k];
      if (i === j) {
        if (!(sum > 0)) return null;
        l[i * n + i] = Math.sqrt(sum);
      } else {
        l[i * n + j] = sum / l[j * n + j];
      }
    }
  }
  return l;
}

function choleskySolve(l: Float64Array, n: number, right: ArrayLike<number>): Float64Array {
  const z = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = right[i];
    for (let k = 0; k < i; k++) sum -= l[i * n + k] * z[k];
    z[i] = sum / l[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = z[i];
    for (let k = i + 1; k < n; k++) sum -= l[k * n + i] * z[k];
    z[i] = sum / l[i * n + i];
  }
  return z;
}

/** Takes parameter `a` out of the equations, so that it does not move. */
function hold(normal: Float64Array, gradient: Float64Array, n: number, a: number) {
  for (let b = 0; b < n; b++) normal[a * n + b] = normal[b * n + a] = 0;
  normal[a * n + a] = 1;
  gradient[a] = 0;
}

/** Fits every peak at once by Levenberg–Marquardt least squares. */
export function fitPeaks(x: readonly number[], y: readonly number[], start: readonly Peak[], shape: Shape, tolerance = 1e-8, companion?: Companion): Fit {
  const count = start.length;
  const per = shape === 'voigt' ? 4 : 3;
  const n = count * per;
  if (count === 0 || x.length <= n) return { peaks: [], curve: x.map(() => 0), rSquared: NaN };

  const step = (x[x.length - 1] - x[0]) / (x.length - 1);
  // center, height, fwhm, eta for each peak, with the range each may move in.
  const p = new Float64Array(n);
  const low = new Float64Array(n);
  const high = new Float64Array(n);
  start.forEach((peak, i) => {
    const o = i * per;
    const reach = Math.max(peak.fwhm, 5 * step);
    p.set([peak.center, peak.height, peak.fwhm], o);
    low.set([peak.center - reach, 0, step], o);
    high.set([peak.center + reach, Infinity, Math.max(MAX_WIDTH, peak.fwhm)], o);
    if (per === 4) {
      p[o + 3] = peak.eta;
      low[o + 3] = 0;
      high[o + 3] = 1;
    }
  });
  const etaOf = (q: Float64Array, o: number) => (per === 4 ? q[o + 3] : startEta(shape));

  const model = (q: Float64Array) => {
    const out = new Float64Array(x.length);
    for (let o = 0; o < n; o += per) {
      const peak = { center: q[o], height: q[o + 1], fwhm: q[o + 2], eta: etaOf(q, o) };
      for (let i = 0; i < x.length; i++) out[i] += peakValue(peak, x[i]);
      if (companion) {
        const away = companion.distance(peak.center);
        for (let i = 0; i < x.length; i++) out[i] += companion.ratio * peakValue(peak, x[i] - away);
      }
    }
    return out;
  };
  const cost = (curve: Float64Array) => {
    let sum = 0;
    for (let i = 0; i < x.length; i++) sum += (y[i] - curve[i]) ** 2;
    return sum;
  };

  const normal = new Float64Array(n * n);
  const gradient = new Float64Array(n);
  const row = new Float64Array(n);
  /** About the largest value each column of the slopes reaches. */
  const scale = new Float64Array(n);
  /** Fills `row` with how the curve at point i changes with each parameter. */
  const slopes = (q: Float64Array, i: number) => {
    for (let o = 0; o < n; o += per) {
      row.fill(0, o, o + per);
      addSlopes(q, o, x[i], 1);
      if (companion) addSlopes(q, o, x[i] - companion.distance(q[o]), companion.ratio);
    }
  };
  const addSlopes = (q: Float64Array, o: number, at: number, share: number) => {
    const w = q[o + 2];
    const eta = etaOf(q, o);
    const u = (at - q[o]) / w;
    const lorentz = 1 / (1 + 4 * u * u);
    const gauss = eta === 1 && per === 3 ? 0 : Math.exp(-4 * LN2 * u * u);
    const slope = (share * q[o + 1] * 8 * u * (eta * lorentz * lorentz + (1 - eta) * LN2 * gauss)) / w;
    row[o] += slope;
    row[o + 1] += share * (eta * lorentz + (1 - eta) * gauss);
    row[o + 2] += slope * u;
    if (per === 4) row[o + 3] += share * q[o + 1] * (lorentz - gauss);
  };
  const linearize = (q: Float64Array, curve: Float64Array) => {
    normal.fill(0);
    gradient.fill(0);
    for (let o = 0; o < n; o += per) {
      scale.set([(1.3 * q[o + 1]) / q[o + 2], 1, q[o + 1] / q[o + 2]], o);
      if (per === 4) scale[o + 3] = 0.2 * q[o + 1];
    }
    for (let i = 0; i < x.length; i++) {
      slopes(q, i);
      const residual = y[i] - curve[i];
      for (let a = 0; a < n; a++) {
        const ra = row[a];
        gradient[a] += ra * residual;
        // Far from its peak a row is tiny, and leaving it out of the products saves most of the work.
        if (Math.abs(ra) < 1e-3 * scale[a]) continue;
        for (let b = 0; b <= a; b++) normal[a * n + b] += ra * row[b];
      }
    }
  };

  let curve = model(p);
  let best = cost(curve);
  let damping = 1e-3;
  let q = p;
  for (let pass = 0; pass < 100 && best > 0; pass++) {
    linearize(q, curve);
    // A parameter pressed against its limit stays put for this step, so that
    // the others move to where they are best without it.
    const pinned = Array.from(q, (v, a) => (v <= low[a] && gradient[a] < 0) || (v >= high[a] && gradient[a] > 0));
    for (let a = 0; a < n; a++) if (pinned[a]) hold(normal, gradient, n, a);
    let improved = false;
    let gain = 0;
    while (damping < 1e10) {
      const damped = Float64Array.from(normal);
      for (let a = 0; a < n; a++) damped[a * n + a] = normal[a * n + a] * (1 + damping) + 1e-12;
      const l = cholesky(damped, n);
      if (l) {
        const move = choleskySolve(l, n, gradient);
        const trial = q.map((v, a) => Math.min(high[a], Math.max(low[a], v + move[a])));
        const trialCurve = model(trial);
        const trialCost = cost(trialCurve);
        if (trialCost < best) {
          gain = (best - trialCost) / best;
          q = trial;
          curve = trialCurve;
          best = trialCost;
          damping = Math.max(1e-9, damping / 5);
          improved = true;
          break;
        }
      }
      damping *= 4;
    }
    if (!improved || gain < tolerance) break;
  }

  // Parameters resting on a limit are held there when the errors are worked out.
  // A peak that shrank to nothing has no position or width to speak of.
  linearize(q, curve);
  const held = Array.from(q, (v, a) => v <= low[a] || v >= high[a] || !(q[a - (a % per) + 1] > 0));
  for (let a = 0; a < n; a++) if (held[a]) hold(normal, gradient, n, a);
  let l = cholesky(normal, n);
  if (!l) {
    // Two peaks on the same spot cannot be told apart. A trace of ridge gives them, and only them, huge errors.
    for (let a = 0; a < n; a++) normal[a * n + a] *= 1 + 1e-9;
    l = cholesky(normal, n);
  }
  const variance = best / (x.length - n);
  const equal = new Float64Array(n * n);
  if (l) {
    for (let a = 0; a < n; a++) {
      const unit = new Float64Array(n);
      unit[a] = 1;
      const column = choleskySolve(l, n, unit);
      for (let b = 0; b < n; b++) equal[b * n + a] = held[a] || held[b] ? 0 : column[b];
    }
  } else {
    equal.fill(NaN);
  }
  // Counting noise is stronger on a tall peak than beside it. This second estimate
  // (the "sandwich") uses the misfit at each point, so it does not assume equal noise.
  const uneven = new Float64Array(n * n);
  if (l) {
    const middle = new Float64Array(n * n);
    for (let i = 0; i < x.length; i++) {
      slopes(q, i);
      const weight = (y[i] - curve[i]) ** 2;
      for (let a = 0; a < n; a++) {
        if (held[a] || Math.abs(row[a]) < 1e-3 * scale[a]) continue;
        const wa = weight * row[a];
        for (let b = 0; b < n; b++) middle[a * n + b] += held[b] ? 0 : wa * row[b];
      }
    }
    const half = new Float64Array(n * n);
    for (let a = 0; a < n; a++) for (let k = 0; k < n; k++) if (equal[a * n + k] !== 0) for (let b = 0; b < n; b++) half[a * n + b] += equal[a * n + k] * middle[k * n + b];
    // Only the entries within one peak are needed below.
    for (let a = 0; a < n; a++) for (let b = a - (a % per); b < a - (a % per) + per; b++) for (let k = 0; k < n; k++) uneven[a * n + b] += half[a * n + k] * equal[k * n + b];
  }

  const mean = y.reduce((a, b) => a + b, 0) / y.length;
  const total = y.reduce((a, b) => a + (b - mean) ** 2, 0);
  const peaks = start.map((_, i): FittedPeak => {
    const o = i * per;
    const peak: Peak = { center: q[o], height: q[o + 1], fwhm: q[o + 2], eta: etaOf(q, o) };
    // The larger of the two estimates, so that neither kind of noise is played down.
    const corner = (o + 1) * n + o + 1;
    const wide = (uneven[corner] * x.length) / (x.length - n) > equal[corner] * variance;
    const covariance = (a: number, b: number) => (wide ? (uneven[a * n + b] * x.length) / (x.length - n) : equal[a * n + b] * variance);
    const sd = (a: number) => Math.sqrt(covariance(a, a));
    const factor = areaFactor(peak.eta);
    const change = [0, peak.fwhm * factor, peak.height * factor, peak.height * peak.fwhm * (LORENTZ_AREA - GAUSS_AREA)];
    let areaVariance = 0;
    for (let a = 0; a < per; a++) for (let b = 0; b < per; b++) areaVariance += change[a] * change[b] * covariance(o + a, o + b);
    const errors = { center: sd(o), height: sd(o + 1), fwhm: sd(o + 2), area: Math.sqrt(Math.max(0, areaVariance)) };
    return {
      ...peak,
      seed: start[i].seed ?? start[i].center,
      area: peakArea(peak),
      errors,
      doubtful: held[o] || held[o + 1] || held[o + 2] || !(peak.height > 3 * errors.height),
    };
  });
  return { peaks: peaks.sort((a, b) => a.center - b.center), curve: Array.from(curve), rSquared: 1 - best / total };
}
