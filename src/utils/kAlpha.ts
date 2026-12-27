import type { Companion } from './peakFit';

/** Copper: Kα1 is 1.540598 Å and Kα2 1.544426 Å, half as strong. Other common tubes are close to the same ratio. */
export const KALPHA2_WAVELENGTH = 1.544426 / 1.540598;
export const KALPHA2_STRENGTH = 0.5;

/** How far above a Kα1 peak its Kα2 companion lies, in degrees 2θ. */
export function kAlpha2Distance(twoTheta: number): number {
  const sine = Math.sin((twoTheta * Math.PI) / 360) * KALPHA2_WAVELENGTH;
  return sine < 1 ? (Math.asin(sine) * 360) / Math.PI - twoTheta : 0;
}

export const COMPANION: Companion = { distance: kAlpha2Distance, ratio: KALPHA2_STRENGTH };
