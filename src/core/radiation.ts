import type { Radiation } from './types';

export const RADIATIONS: Radiation[] = [
  { name: 'Cu Kα', ka1: 1.540593, ka2: 1.544427, ratio: 0.5, anode: 'Cu' },
  { name: 'Co Kα', ka1: 1.788996, ka2: 1.792835, ratio: 0.5, anode: 'Co' },
  { name: 'Mo Kα', ka1: 0.709317, ka2: 0.713607, ratio: 0.5, anode: 'Mo' },
  { name: 'Cr Kα', ka1: 2.289726, ka2: 2.293651, ratio: 0.5, anode: 'Cr' },
  { name: 'Fe Kα', ka1: 1.936041, ka2: 1.939973, ratio: 0.5, anode: 'Fe' },
  { name: 'Ag Kα', ka1: 0.559421, ka2: 0.563813, ratio: 0.5, anode: 'Ag' },
  { name: 'Cu Kα1 only', ka1: 1.540593, anode: 'Cu' },
];

const K_BETA: Record<string, number> = { Cu: 1.392234, Co: 1.620826, Mo: 0.632303, Cr: 2.084912, Fe: 1.75664, Ag: 0.497082 };

/** Match a wavelength read from a file to a known tube, or describe it as a custom one. */
export function radiationFor(ka1: number, ka2?: number, ratio?: number): Radiation | undefined {
  if (!(ka1 > 0.05 && ka1 < 10)) return undefined;
  const known = RADIATIONS.find((r) => r.ka2 && Math.abs(r.ka1 - ka1) < 0.001);
  const second = ka2 && ka2 > ka1 && ka2 < ka1 * 1.02 && ratio !== 0 ? ka2 : undefined;
  if (known && second) return { ...known, ratio: ratio || 0.5 };
  if (known) return { name: `${known.anode} Kα1 only`, ka1: known.ka1, anode: known.anode };
  return { name: 'Custom', ka1, ...(second ? { ka2: second, ratio: ratio || 0.5 } : {}) };
}

const RAD = Math.PI / 180;
export const dFromAngle = (angle: number, wavelength: number) => wavelength / (2 * Math.sin((angle / 2) * RAD));
export const qFromAngle = (angle: number, wavelength: number) => (4 * Math.PI * Math.sin((angle / 2) * RAD)) / wavelength;
/** 2θ in degrees, or NaN when the spacing is out of reach. */
export const angleFromD = (d: number, wavelength: number) => (2 * Math.asin(wavelength / (2 * d))) / RAD;
/** Position of the Kα2 partner of a Kα1 line. */
export const ka2Angle = (angle: number, r: Radiation) =>
  (2 * Math.asin(Math.min(1, (Math.sin((angle / 2) * RAD) * (r.ka2 ?? r.ka1)) / r.ka1))) / RAD;

/** Angles of weak peaks that sit where residual Kβ radiation would put a copy of a strong one. */
export function kBetaGhosts(peaks: { angle: number; area: number }[], r: Radiation): Set<number> {
  const beta = r.anode ? K_BETA[r.anode] : undefined;
  const out = new Set<number>();
  if (!beta) return out;
  for (const p of peaks)
    for (const q of peaks) {
      const ghost = (2 * Math.asin((Math.sin((q.angle / 2) * RAD) * beta) / r.ka1)) / RAD;
      if (Math.abs(ghost - p.angle) < 0.12 && p.area < 0.15 * q.area) out.add(p.angle);
    }
  return out;
}
