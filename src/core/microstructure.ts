import { linearFit } from './lm';
import type { Params, Peak, WilliamsonHall } from './types';

const RAD = Math.PI / 180;

/** Instrumental FWHM in degrees at a given 2θ. */
export function instrumentWidth(angle: number, size: Params['size']): number {
  if (!size.caglioti) return Math.max(0, size.instrumentFwhm || 0);
  const t = Math.tan((angle / 2) * RAD);
  return Math.sqrt(Math.max(0, size.caglioti.u * t * t + size.caglioti.v * t + size.caglioti.w));
}

/** Sample broadening left after removing the instrument, in degrees; null when nothing is left. */
export function sampleWidth(fwhm: number, angle: number, size: Params['size']): number | null {
  const b = instrumentWidth(angle, size);
  if (!(fwhm > b)) return null;
  if (size.correction === 'gaussian') return Math.sqrt(fwhm * fwhm - b * b);
  if (size.correction === 'lorentzian') return fwhm - b;
  return fwhm - (b * b) / fwhm;
}

/** Crystallite size in nm from D = Kλ / (β cos θ), with λ in Å. */
export function addSizes(peaks: Peak[], wavelength: number, size: Params['size']): Peak[] {
  const scherrer = (fwhm: number, angle: number) => {
    const beta = sampleWidth(fwhm, angle, size);
    return beta === null ? null : (size.shapeFactor * wavelength) / (beta * RAD * Math.cos((angle / 2) * RAD)) / 10;
  };
  return peaks.map((p) => {
    const rest: Peak = { ...p, size: undefined, sizeError: undefined };
    const d = scherrer(p.fwhm, p.angle);
    if (d === null) return rest;
    if (!p.fwhmError) return { ...rest, size: d };
    const h = p.fwhm * 1e-4;
    const slope = ((scherrer(p.fwhm + h, p.angle) ?? d) - d) / h;
    const error = Math.abs(slope) * p.fwhmError;
    // A width indistinguishable from the instrument's gives no usable size.
    return error > d ? rest : { ...rest, size: d, sizeError: error };
  });
}

/** β cos θ = Kλ/D + 4ε sin θ. Needs at least three usable, fitted peaks. */
export function williamsonHall(peaks: Peak[], wavelength: number, size: Params['size']): WilliamsonHall | null {
  const pts = peaks.flatMap((p) => {
    const beta = p.fitted ? sampleWidth(p.fwhm, p.angle, size) : null;
    if (beta === null) return [];
    const theta = (p.angle / 2) * RAD;
    const y = beta * RAD * Math.cos(theta);
    return [{ x: 4 * Math.sin(theta), y, angle: p.angle, w: 1 / Math.max((p.fwhmError ?? 0) / p.fwhm, 0.02) ** 2 / (y * y) }];
  });
  if (pts.length < 3) return null;
  const f = linearFit(pts.map((p) => [1, p.x]), pts.map((p) => p.y), pts.map((p) => p.w));
  if (!f) return null;
  const [intercept, slope] = f.params;
  const wt = pts.reduce((s, p) => s + p.w, 0);
  const mean = pts.reduce((s, p) => s + p.w * p.y, 0) / wt;
  const total = pts.reduce((s, p) => s + p.w * (p.y - mean) ** 2, 0);
  // An intercept within its own error of zero puts no upper limit on the size.
  const d = intercept > f.errors[0] ? (size.shapeFactor * wavelength) / intercept / 10 : null;
  return {
    size: d,
    sizeError: d === null ? null : (d * f.errors[0]) / intercept,
    strain: slope,
    strainError: f.errors[1],
    r2: total > 0 ? 1 - f.chi2 / total : 0,
    points: pts.map(({ x, y, angle }) => ({ x, y, angle })),
    slope,
    intercept,
  };
}

/** Fit FWHM² = U tan²θ + V tan θ + W to the peaks of a line-profile standard. */
export function calibrateInstrument(peaks: Peak[]): { u: number; v: number; w: number } | null {
  const good = peaks.filter((p) => p.fitted);
  if (good.length < 4) return null;
  const rows = good.map((p) => {
    const t = Math.tan((p.angle / 2) * RAD);
    return [t * t, t, 1];
  });
  const f = linearFit(rows, good.map((p) => p.fwhm ** 2), good.map((p) => 1 / (2 * p.fwhm * Math.max(p.fwhmError ?? 0, 0.02 * p.fwhm)) ** 2));
  if (!f) return null;
  const [u, v, w] = f.params;
  if (rows.some((r) => r[0] * u + r[1] * v + w <= 0)) return null;
  return { u, v, w };
}

/**
 * Crystalline share of the scattering above a straight-segment baseline (the lower convex hull).
 * What the background curve holds above that baseline is counted as amorphous.
 */
export function crystallinity(x: number[], y: number[], background: number[]): number | null {
  if (x.length < 10) return null;
  const hull: number[] = [];
  for (let i = 0; i < x.length; i++) {
    while (hull.length > 1) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      if ((background[b] - background[a]) * (x[i] - x[a]) >= (background[i] - background[a]) * (x[b] - x[a])) hull.pop();
      else break;
    }
    hull.push(i);
  }
  let crystalline = 0;
  let amorphous = 0;
  let k = 0;
  for (let i = 1; i < x.length; i++) {
    while (k < hull.length - 2 && i > hull[k + 1]) k++;
    const [a, b] = [hull[k], hull[k + 1]];
    const base = background[a] + ((background[b] - background[a]) * (x[i] - x[a])) / (x[b] - x[a]);
    const dx = x[i] - x[i - 1];
    crystalline += (y[i] - background[i]) * dx;
    amorphous += Math.max(0, background[i] - base) * dx;
  }
  crystalline = Math.max(0, crystalline);
  return crystalline + amorphous > 0 ? (100 * crystalline) / (crystalline + amorphous) : null;
}
