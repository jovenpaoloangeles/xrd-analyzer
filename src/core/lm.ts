/** Solve A x = b by Gaussian elimination with pivoting. Returns null if singular. */
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (!(Math.abs(m[p][c]) > 1e-14)) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

export function invert(a: number[][]): number[][] | null {
  const n = a.length;
  const cols: number[][] = [];
  for (let i = 0; i < n; i++) {
    const col = solve(a, Array.from({ length: n }, (_, k) => (k === i ? 1 : 0)));
    if (!col) return null;
    cols.push(col);
  }
  return Array.from({ length: n }, (_, r) => cols.map((c) => c[r]));
}

/** Weighted linear least squares; rows are the design matrix. Errors are scaled by reduced χ². */
export function linearFit(rows: number[][], y: number[], w?: number[]) {
  const n = rows[0].length;
  const ata = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const atb = new Array<number>(n).fill(0);
  rows.forEach((r, i) => {
    const wi = w ? w[i] : 1;
    for (let a = 0; a < n; a++) {
      atb[a] += wi * r[a] * y[i];
      for (let b = 0; b < n; b++) ata[a][b] += wi * r[a] * r[b];
    }
  });
  // Scale to unit diagonal so parameters of very different size stay solvable.
  const s = ata.map((r, i) => (r[i] > 0 ? 1 / Math.sqrt(r[i]) : 1));
  const scaled = ata.map((r, i) => r.map((v, j) => v * s[i] * s[j]));
  const sol = solve(scaled, atb.map((v, i) => v * s[i]));
  const inv = invert(scaled);
  if (!sol || !inv) return null;
  const params = sol.map((v, i) => v * s[i]);
  let chi2 = 0;
  rows.forEach((r, i) => {
    const e = y[i] - r.reduce((t, v, k) => t + v * params[k], 0);
    chi2 += (w ? w[i] : 1) * e * e;
  });
  const red = rows.length > n ? chi2 / (rows.length - n) : 0;
  return { params, errors: inv.map((r, i) => Math.sqrt(Math.max(0, r[i] * red)) * s[i]), chi2 };
}

export interface LMOptions {
  lower?: number[];
  upper?: number[];
  /** Finite-difference step for each parameter. */
  steps: number[];
  maxIterations?: number;
  tolerance?: number;
  onIteration?: (iteration: number, chi2: number) => void;
}

export interface LMResult {
  params: number[];
  /** Standard errors scaled by √(reduced χ²); 0 for parameters stuck at a bound. */
  errors: number[];
  chi2: number;
  iterations: number;
  converged: boolean;
}

/** Bounded Levenberg–Marquardt. `residuals` writes (observed − model)/σ into `out`. */
export function levenbergMarquardt(
  residuals: (p: number[], out: Float64Array) => void,
  count: number,
  initial: number[],
  { lower, upper, steps, maxIterations = 60, tolerance = 1e-7, onIteration }: LMOptions
): LMResult {
  const n = initial.length;
  const clip = (v: number, i: number) => Math.min(upper?.[i] ?? Infinity, Math.max(lower?.[i] ?? -Infinity, v));
  let p = initial.map(clip);
  let r = new Float64Array(count);
  let trial = new Float64Array(count);
  const sum = (a: Float64Array) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * a[i];
    return s;
  };
  residuals(p, r);
  let chi2 = sum(r);
  if (!Number.isFinite(chi2)) throw new Error('The starting model could not be evaluated.');
  let lambda = 1e-3;
  let converged = false;
  let iterations = 0;
  let tiny = 0;
  const jac = Array.from({ length: n }, () => new Float64Array(count));

  const jacobian = () => {
    for (let k = 0; k < n; k++) {
      const q = [...p];
      const h = p[k] + steps[k] > (upper?.[k] ?? Infinity) ? -steps[k] : steps[k];
      q[k] += h;
      residuals(q, trial);
      const j = jac[k];
      for (let i = 0; i < count; i++) j[i] = (r[i] - trial[i]) / h; // d(model)/dp
    }
  };
  const normal = () => {
    const a = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const g = new Array<number>(n).fill(0);
    for (let k = 0; k < n; k++) {
      const jk = jac[k];
      for (let i = 0; i < count; i++) g[k] += jk[i] * r[i];
      for (let m = 0; m <= k; m++) {
        const jm = jac[m];
        let s = 0;
        for (let i = 0; i < count; i++) s += jk[i] * jm[i];
        a[k][m] = a[m][k] = s;
      }
    }
    return { a, g };
  };
  const freeOf = (a: number[][], g: number[]) =>
    p.map((_, k) => k).filter(
      (k) => a[k][k] > 0 && !(p[k] <= (lower?.[k] ?? -Infinity) && g[k] < 0) && !(p[k] >= (upper?.[k] ?? Infinity) && g[k] > 0)
    );

  while (iterations < maxIterations && !converged) {
    iterations++;
    jacobian();
    const { a, g } = normal();
    const free = freeOf(a, g);
    if (!free.length) {
      converged = true;
      break;
    }
    const s = free.map((k) => 1 / Math.sqrt(a[k][k]));
    let improved = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const m = free.map((k, i) => free.map((l, j) => a[k][l] * s[i] * s[j] + (i === j ? lambda : 0)));
      const step = solve(m, free.map((k, i) => g[k] * s[i]));
      if (step) {
        const q = [...p];
        free.forEach((k, i) => (q[k] = clip(p[k] + step[i] * s[i], k)));
        residuals(q, trial);
        const next = sum(trial);
        if (Number.isFinite(next) && next <= chi2) {
          // A tiny gain only means convergence when the step was not held back by damping.
          tiny = chi2 - next <= tolerance * chi2 ? tiny + (attempt === 0 && lambda < 1 ? 2 : 1) : 0;
          converged = tiny >= 4;
          p = q;
          [r, trial] = [trial, r];
          chi2 = next;
          lambda = Math.max(lambda / 8, 1e-10);
          improved = true;
          break;
        }
      }
      lambda *= 6;
    }
    onIteration?.(iterations, chi2);
    if (!improved) converged = true; // no downhill step left
  }

  const errors = new Array<number>(n).fill(0);
  jacobian();
  const { a, g } = normal();
  const free = freeOf(a, g);
  if (free.length && count > free.length) {
    const s = free.map((k) => 1 / Math.sqrt(a[k][k]));
    const inv = invert(free.map((k, i) => free.map((l, j) => a[k][l] * s[i] * s[j])));
    const red = chi2 / (count - free.length);
    if (inv) free.forEach((k, i) => (errors[k] = Math.sqrt(Math.max(0, inv[i][i] * red)) * s[i]));
  }
  return { params: p, errors, chi2, iterations, converged };
}
