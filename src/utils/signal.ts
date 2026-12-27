// The same code as in Raman Analyzer (src/lib/process.ts), where it is checked against SciPy and pybaselines.
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Noise level from point-to-point differences, which peaks and background barely touch. */
export function noiseLevel(y: readonly number[]): number {
  if (y.length < 4) return 0;
  // Second differences cancel slopes; for white noise their spread is √6 times the noise.
  const differences: number[] = [];
  for (let i = 1; i < y.length - 1; i++) differences.push(y[i - 1] - 2 * y[i] + y[i + 1]);
  const centre = median(differences);
  return (1.4826 * median(differences.map((d) => Math.abs(d - centre)))) / Math.sqrt(6);
}

/** Solves a small dense system by Gaussian elimination; null when it has no single answer. */
export function solveDense(matrix: readonly (readonly number[])[], right: readonly number[]): number[] | null {
  const n = right.length;
  const a = matrix.map((row, i) => [...row, right[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (!(Math.abs(a[pivot][col]) > 1e-300)) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    for (let r = col + 1; r < n; r++) {
      const factor = a[r][col] / a[col][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) a[r][c] -= factor * a[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = a[r][n];
    for (let c = r + 1; c < n; c++) sum -= a[r][c] * x[c];
    x[r] = sum / a[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}

/** Least-squares polynomial through (t, y); returns its coefficients, constant first. */
function polynomial(t: readonly number[], y: readonly number[], order: number): number[] | null {
  const size = order + 1;
  const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const right = new Array<number>(size).fill(0);
  for (let i = 0; i < t.length; i++) {
    const powers = [1];
    for (let p = 1; p < size; p++) powers.push(powers[p - 1] * t[i]);
    for (let r = 0; r < size; r++) {
      right[r] += powers[r] * y[i];
      for (let c = 0; c < size; c++) matrix[r][c] += powers[r] * powers[c];
    }
  }
  return solveDense(matrix, right);
}

const evaluate = (coefficients: readonly number[], t: number) => coefficients.reduceRight((sum, c) => sum * t + c, 0);

/** Savitzky–Golay smoothing. At the ends, the first and last full windows are used. */
export function savitzkyGolay(y: readonly number[], window: number, order = 2): number[] {
  const size = Math.min(window | 1, y.length % 2 ? y.length : y.length - 1);
  if (size < 3 || order >= size) return [...y];
  const half = size >> 1;
  const t = Array.from({ length: size }, (_, i) => (i - half) / half);
  // The smoothed centre is a fixed weighted sum of the window; find the weights once.
  const weights = t.map((_, i) => polynomial(t, t.map((__, j) => (i === j ? 1 : 0)), order)?.[0] ?? 0);
  const out = new Array<number>(y.length);
  for (let i = half; i < y.length - half; i++) {
    let sum = 0;
    for (let k = 0; k < size; k++) sum += weights[k] * y[i - half + k];
    out[i] = sum;
  }
  const first = polynomial(t, y.slice(0, size), order);
  const last = polynomial(t, y.slice(-size), order);
  for (let i = 0; i < half; i++) {
    out[i] = first ? evaluate(first, t[i]) : y[i];
    out[y.length - 1 - i] = last ? evaluate(last, t[size - 1 - i]) : y[y.length - 1 - i];
  }
  return out;
}

/** Solves (W + λDᵀD) z = W y, where D takes second differences. */
function whittaker(y: readonly number[], w: readonly number[], lambda: number): number[] {
  const n = y.length;
  const d = new Array<number>(n);
  const l1 = new Array<number>(n).fill(0);
  const l2 = new Array<number>(n).fill(0);
  const z = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const edge = Math.min(i, n - 1 - i);
    const main = w[i] + lambda * (edge === 0 ? 1 : edge === 1 ? 5 : 6);
    const next = i < n - 1 ? lambda * (i === 0 || i === n - 2 ? -2 : -4) : 0;
    const after = i < n - 2 ? lambda : 0;
    const p1 = i > 0 ? l1[i - 1] : 0;
    const p2 = i > 1 ? l2[i - 2] : 0;
    d[i] = main - (i > 0 ? p1 * p1 * d[i - 1] : 0) - (i > 1 ? p2 * p2 * d[i - 2] : 0);
    l1[i] = (next - (i > 0 ? p1 * l2[i - 1] * d[i - 1] : 0)) / d[i];
    l2[i] = after / d[i];
    z[i] = w[i] * y[i] - (i > 0 ? p1 * z[i - 1] : 0) - (i > 1 ? p2 * z[i - 2] : 0);
  }
  for (let i = n - 1; i >= 0; i--) {
    z[i] = z[i] / d[i] - (i < n - 1 ? l1[i] * z[i + 1] : 0) - (i < n - 2 ? l2[i] * z[i + 2] : 0);
  }
  return z;
}

/**
 * Asymmetrically reweighted penalized least squares (Baek et al., Analyst 2015):
 * a smooth curve that points above it, the peaks, stop pulling on.
 * `cutoff` is in points: waves longer than this pass into the baseline.
 */
export function arplsBaseline(y: readonly number[], cutoff: number): number[] {
  const lambda = (cutoff / (2 * Math.PI)) ** 4;
  let w = new Array<number>(y.length).fill(1);
  let z = [...y];
  for (let pass = 0; pass < 50; pass++) {
    z = whittaker(y, w, lambda);
    const below: number[] = [];
    for (let i = 0; i < y.length; i++) if (y[i] < z[i]) below.push(y[i] - z[i]);
    if (below.length < 2) break;
    const mean = below.reduce((a, b) => a + b, 0) / below.length;
    const spread = Math.sqrt(below.reduce((a, b) => a + (b - mean) ** 2, 0) / below.length);
    if (!(spread > 0)) break;
    const next = y.map((v, i) => 1 / (1 + Math.exp(Math.min(500, (2 * (v - z[i] - (2 * spread - mean))) / spread))));
    let change = 0;
    let total = 0;
    for (let i = 0; i < w.length; i++) {
      change += (w[i] - next[i]) ** 2;
      total += w[i] ** 2;
    }
    w = next;
    if (Math.sqrt(change / total) < 1e-3) break;
  }
  return z;
}
