import { solveDense } from './signal';

export interface BackgroundSubtractionResult {
  corrected: number[];
  background: number[];
}

export type BackgroundMethod = 'sliding' | 'spline' | 'rollingBall';

export interface BackgroundOptions {
  enabled: boolean;
  method?: string;
  /** Width in degrees. Must be well above the width of the peaks, or it takes part of them. */
  windowSize?: number;
  /** How many times the rolling-ball curve is smoothed. */
  iterations?: number;
}

/** Mean of the points within `half` places of each point; fewer at the ends. */
function movingAverage(y: readonly number[], half: number): number[] {
  const sums = [0];
  for (const v of y) sums.push(sums[sums.length - 1] + v);
  return y.map((_, i) => {
    const from = Math.max(0, i - half);
    const to = Math.min(y.length, i + half + 1);
    return (sums[to] - sums[from]) / (to - from);
  });
}

/** Lowest (or, with `sign` −1, highest) value within `half` places of each point. */
function movingExtreme(y: readonly number[], half: number, sign: 1 | -1): number[] {
  // Positions that could still be the lowest, lowest first.
  const queue: number[] = [];
  const out = new Array<number>(y.length);
  let head = 0;
  for (let i = 0; i < y.length + half; i++) {
    if (i < y.length) {
      while (queue.length > head && sign * y[queue[queue.length - 1]] >= sign * y[i]) queue.pop();
      queue.push(i);
    }
    const at = i - half;
    if (at < 0) continue;
    while (queue[head] < at - half) head++;
    out[at] = y[queue[head]];
  }
  return out;
}

/** Lowest point of the smoothed pattern in a moving window, smoothed again. */
function slidingBackground(calm: readonly number[], half: number): number[] {
  return movingAverage(movingExtreme(calm, half, 1), half);
}

/** Everything a flat probe of this width cannot reach into from below is cut off as a peak. */
function rollingBackground(calm: readonly number[], half: number, iterations: number): number[] {
  let curve = movingExtreme(movingExtreme(calm, half, 1), half, -1);
  for (let pass = 0; pass < iterations; pass++) curve = movingAverage(curve, Math.max(1, Math.round(half / 3)));
  return curve;
}

/** A natural cubic spline through one low point in each window. */
function splineBackground(x: readonly number[], calm: readonly number[], width: number): number[] {
  const parts = Math.max(2, Math.round((x[x.length - 1] - x[0]) / width));
  const knots: { x: number; y: number }[] = [];
  let i = 0;
  for (let part = 1; part <= parts; part++) {
    const end = x[0] + ((x[x.length - 1] - x[0]) * part) / parts;
    let lowest = -1;
    for (; i < x.length && (x[i] <= end || part === parts); i++) if (lowest < 0 || calm[i] < calm[lowest]) lowest = i;
    if (lowest >= 0) knots.push({ x: x[lowest], y: calm[lowest] });
  }
  const n = knots.length;
  if (n < 3) return calm.map(() => Math.min(...calm));

  // Second derivatives of the spline, zero at both ends.
  const matrix = knots.map(() => new Array<number>(n).fill(0));
  const right = new Array<number>(n).fill(0);
  matrix[0][0] = matrix[n - 1][n - 1] = 1;
  for (let k = 1; k < n - 1; k++) {
    const before = knots[k].x - knots[k - 1].x;
    const after = knots[k + 1].x - knots[k].x;
    matrix[k][k - 1] = before;
    matrix[k][k] = 2 * (before + after);
    matrix[k][k + 1] = after;
    right[k] = 6 * ((knots[k + 1].y - knots[k].y) / after - (knots[k].y - knots[k - 1].y) / before);
  }
  const bend = solveDense(matrix, right) ?? new Array<number>(n).fill(0);
  let k = 0;
  return x.map((at) => {
    // Level beyond the first and last knot, where a cubic would run away.
    if (at <= knots[0].x) return knots[0].y;
    if (at >= knots[n - 1].x) return knots[n - 1].y;
    while (at > knots[k + 1].x) k++;
    const h = knots[k + 1].x - knots[k].x;
    const p = (knots[k + 1].x - at) / h;
    const q = 1 - p;
    return p * knots[k].y + q * knots[k + 1].y + (((p ** 3 - p) * bend[k] + (q ** 3 - q) * bend[k + 1]) * h * h) / 6;
  });
}

export const subtractBackground = (
  x: number[],
  y: number[],
  options: BackgroundOptions = { enabled: false }
): BackgroundSubtractionResult => {
  if (!options.enabled || y.length < 3) {
    return { corrected: [...y], background: new Array(y.length).fill(0) };
  }
  const width = options.windowSize && options.windowSize > 0 ? options.windowSize : 5;
  const step = Math.abs(x[x.length - 1] - x[0]) / (x.length - 1) || 1;
  const half = Math.max(1, Math.round(width / step / 2));
  // A little smoothing first, or the background would follow the lowest noise.
  const calm = movingAverage(y, Math.floor(half / 10));

  const background =
    options.method === 'spline'
      ? splineBackground(x, calm, width)
      : options.method === 'rollingBall'
        ? rollingBackground(calm, half, Math.max(1, Math.min(20, options.iterations || 3)))
        : slidingBackground(calm, half);
  return { corrected: y.map((v, i) => v - background[i]), background };
};
