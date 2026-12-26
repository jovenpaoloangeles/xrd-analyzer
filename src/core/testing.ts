import { pseudoVoigt } from './profile';
import { ka2Angle } from './radiation';
import type { Peak, Radiation } from './types';

/** Repeatable normally distributed noise for tests. */
export function gaussianNoise(seed = 1) {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

export const grid = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

/** Kα1 + Kα2 pseudo-Voigt line at `x`. */
export const doublet = (x: number, center: number, height: number, fwhm: number, eta: number, r: Radiation) =>
  height * (pseudoVoigt(x - center, fwhm, eta) + (r.ka2 ? (r.ratio ?? 0.5) * pseudoVoigt(x - ka2Angle(center, r), fwhm, eta) : 0));

export const peakAt = (angle: number, area = 100, more: Partial<Peak> = {}): Peak => ({
  angle, area, height: area, fwhm: 0.1, eta: 0.5, d: 1, relative: 100, fitted: true, ...more,
});
