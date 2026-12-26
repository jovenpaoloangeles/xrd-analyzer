import { linearFit, solve } from './lm';
import type { BackgroundMethod } from './types';

export const median = (values: number[]): number => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const maxOf = (a: ArrayLike<number>) => {
  let m = -Infinity;
  for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
  return m;
};
export const minOf = (a: ArrayLike<number>) => {
  let m = Infinity;
  for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i];
  return m;
};

export const medianStep = (x: number[]) => median(x.slice(1).map((v, i) => v - x[i])) || 1;

/** Nearest usable Savitzky–Golay window: odd, larger than the order, no longer than the data. */
export const validWindow = (window: number, order: number, length: number): number => {
  let w = Number.isFinite(window) ? Math.round(window) : 5;
  w = Math.max(w, order + 2, 3);
  if (w % 2 === 0) w++;
  while (w > length) w -= 2;
  return w;
};

/** Savitzky–Golay smoothing (zeroth derivative). Edges are evaluated from the first and last window. */
export function savitzkyGolay(y: number[], window: number, order: number): number[] {
  const deg = Math.max(0, Math.min(6, Math.round(Number.isFinite(order) ? order : 2)));
  const w = validWindow(window, deg, y.length);
  if (w <= deg) return [...y];
  const h = (w - 1) / 2;
  const t = Array.from({ length: w }, (_, i) => (i - h) / Math.max(1, h));
  const ata = Array.from({ length: deg + 1 }, (_, a) =>
    Array.from({ length: deg + 1 }, (_, b) => t.reduce((s, v) => s + v ** (a + b), 0))
  );
  // weights[p] reproduces the fitted polynomial at window position p
  const weights = t.map((tp) => {
    const c = solve(ata, Array.from({ length: deg + 1 }, (_, a) => tp ** a))!;
    return t.map((v) => c.reduce((s, ck, k) => s + ck * v ** k, 0));
  });
  return y.map((_, i) => {
    const start = Math.min(Math.max(0, i - h), y.length - w);
    const k = weights[i - start];
    let s = 0;
    for (let j = 0; j < w; j++) s += k[j] * y[start + j];
    return s;
  });
}

export function movingAverage(y: number[], half: number): number[] {
  if (half < 1) return [...y];
  const c = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; i++) c[i + 1] = c[i] + y[i];
  return y.map((_, i) => {
    const h = Math.min(half, i, y.length - 1 - i); // symmetric, so slopes are preserved
    return (c[i + h + 1] - c[i - h]) / (2 * h + 1);
  });
}

/** Counting-noise level from second differences, robust against peaks. Zero when there are too few points to tell. */
export function noiseLevel(y: number[]): number {
  if (y.length < 25) return 0;
  const d: number[] = [];
  for (let i = 1; i < y.length - 1; i++) d.push(Math.abs(y[i - 1] - 2 * y[i] + y[i + 1]));
  return (1.4826 * median(d)) / Math.sqrt(6);
}

const erode = (y: number[], ball: Float64Array) => {
  const n = (ball.length - 1) / 2;
  return y.map((_, i) => {
    let m = Infinity;
    for (let k = Math.max(-n, -i); k <= Math.min(n, y.length - 1 - i); k++) m = Math.min(m, y[i + k] - ball[k + n]);
    return m;
  });
};
const dilate = (y: number[], ball: Float64Array) => {
  const n = (ball.length - 1) / 2;
  return y.map((_, i) => {
    let m = -Infinity;
    for (let k = Math.max(-n, -i); k <= Math.min(n, y.length - 1 - i); k++) m = Math.max(m, y[i + k] + ball[k + n]);
    return m;
  });
};

function snip(y: number[], half: number): number[] {
  const low = Math.min(0, minOf(y));
  let v = y.map((q) => Math.log(Math.log(Math.sqrt(q - low + 1) + 1) + 1));
  for (let m = half; m >= 1; m--) {
    const next = [...v];
    for (let i = 0; i < v.length; i++) {
      const k = Math.min(m, i, v.length - 1 - i);
      if (k > 0) next[i] = Math.min(v[i], (v[i - k] + v[i + k]) / 2);
    }
    v = next;
  }
  return v.map((q) => (Math.exp(Math.exp(q) - 1) - 1) ** 2 - 1 + low);
}

export const chebyshev = (t: number, n: number): number[] => {
  const c = [1, t];
  for (let k = 2; k < n; k++) c.push(2 * t * c[k - 1] - c[k - 2]);
  return c.slice(0, n);
};

function polynomial(x: number[], y: number[], order: number): number[] {
  const span = x[x.length - 1] - x[0] || 1;
  const rows = x.map((v) => chebyshev((2 * (v - x[0])) / span - 1, order + 1));
  let use = x.map(() => true);
  let fit = y;
  for (let it = 0; it < 40; it++) {
    const idx = use.flatMap((u, i) => (u ? [i] : []));
    if (idx.length < order + 3) break;
    const f = linearFit(idx.map((i) => rows[i]), idx.map((i) => y[i]));
    if (!f) break;
    fit = rows.map((r) => r.reduce((s, v, k) => s + v * f.params[k], 0));
    // Points below the curve are background plus noise, so they set the clipping level.
    const below = y.flatMap((v, i) => (v < fit[i] ? [(v - fit[i]) ** 2] : []));
    const sigma = Math.sqrt(median(below)) * 1.4826;
    const next = y.map((v, i) => v <= fit[i] + 2.5 * sigma);
    if (next.every((v, i) => v === use[i])) break;
    use = next;
  }
  return fit;
}

function spline(x: number[], y: number[], half: number): number[] {
  const width = Math.max(3, half * 2);
  const ax: number[] = [];
  const ay: number[] = [];
  const segments = Math.max(2, Math.round(y.length / width));
  for (let s = 0; s < segments; s++) {
    const from = Math.floor((s * y.length) / segments);
    const to = Math.floor(((s + 1) * y.length) / segments);
    const idx = Array.from({ length: to - from }, (_, i) => from + i).sort((a, b) => y[a] - y[b]);
    const low = idx.slice(0, Math.max(1, Math.ceil(idx.length * 0.3)));
    ax.push(low.reduce((t, i) => t + x[i], 0) / low.length);
    ay.push(low.reduce((t, i) => t + y[i], 0) / low.length);
  }
  // An anchor stranded on a wide peak sits above the line through its neighbours by far more than the rest do.
  const lift = ay.map((v, i) =>
    i && i < ay.length - 1 ? v - (ay[i - 1] + ((ay[i + 1] - ay[i - 1]) * (ax[i] - ax[i - 1])) / (ax[i + 1] - ax[i - 1])) : 0
  );
  const spread = median(lift.map(Math.abs)) * 1.4826;
  const keep = ax.map((_, i) => lift[i] <= 4 * spread + 1e-9);
  return cubic(ax.filter((_, i) => keep[i]), ay.filter((_, i) => keep[i]), x);
}

/** Monotone cubic (Fritsch–Carlson) interpolation: no overshoot between anchors. Linear beyond the ends. */
export function cubic(ax: number[], ay: number[], x: number[]): number[] {
  const n = ax.length;
  if (n === 1) return x.map(() => ay[0]);
  const s = ax.slice(1).map((v, i) => (ay[i + 1] - ay[i]) / (v - ax[i]));
  const m = ax.map((_, i) =>
    i === 0 ? s[0] : i === n - 1 ? s[n - 2] : s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i])
  );
  let k = 0;
  return x.map((v) => {
    if (v <= ax[0]) return ay[0] + m[0] * (v - ax[0]);
    if (v >= ax[n - 1]) return ay[n - 1] + m[n - 1] * (v - ax[n - 1]);
    while (k < n - 2 && v > ax[k + 1]) k++;
    const h = ax[k + 1] - ax[k];
    const t = (v - ax[k]) / h;
    return (
      ay[k] * (1 + 2 * t) * (1 - t) ** 2 + h * m[k] * t * (1 - t) ** 2 + ay[k + 1] * t * t * (3 - 2 * t) + h * m[k + 1] * t * t * (t - 1)
    );
  });
}

/** Estimated background under the pattern. `width` is in degrees and should exceed the widest peak base. */
export function estimateBackground(x: number[], y: number[], method: BackgroundMethod, width: number, order = 5): number[] {
  if (y.length < 5) return y.map(() => 0);
  const step = medianStep(x);
  const half = Math.max(1, Math.min(Math.floor(y.length / 2) - 1, Math.round((width > 0 ? width : 3) / 2 / step)));
  if (method === 'polynomial') return polynomial(x, y, Math.max(0, Math.min(12, Math.round(order))));
  if (method === 'spline') return spline(x, y, half);
  // Average the noise first, otherwise a minimum filter follows its lower edge.
  const calm = movingAverage(y, Math.max(1, Math.round(half / 6)));
  if (method === 'snip') return movingAverage(snip(calm, half), Math.round(half / 4));
  const height = method === 'rolling' ? 0.1 * (maxOf(calm) - minOf(calm)) : 0;
  const ball = Float64Array.from({ length: 2 * half + 1 }, (_, i) => height * (Math.sqrt(1 - ((i - half) / (half + 1)) ** 2) - 1));
  return movingAverage(dilate(erode(calm, ball), ball), Math.round(half / 2));
}
