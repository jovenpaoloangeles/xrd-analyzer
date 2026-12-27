import type { CrystalStructure } from '../types';
import { atomsInCell } from './cifParser';
import { scatteringFactor } from './scatteringFactors';

const RAD = Math.PI / 180;
const MAX_INDICES = 400_000;

export type System = 'cubic' | 'tetragonal' | 'orthorhombic' | 'hexagonal' | 'rhombohedral' | 'monoclinic' | 'triclinic';

/** The shape of the cell, which says which of its numbers are free to change. */
export function systemOf(s: CrystalStructure): System {
  const eq = (p: number, q: number) => Math.abs(p - q) < 1e-3 * Math.max(1, Math.abs(p) / 10);
  const right = [s.alpha, s.beta, s.gamma].map((v) => eq(v, 90));
  if (right.every(Boolean)) return eq(s.a, s.b) ? (eq(s.a, s.c) ? 'cubic' : 'tetragonal') : 'orthorhombic';
  if (right[0] && right[1] && eq(s.gamma, 120) && eq(s.a, s.b)) return 'hexagonal';
  if (eq(s.a, s.b) && eq(s.a, s.c) && eq(s.alpha, s.beta) && eq(s.alpha, s.gamma)) return 'rhombohedral';
  if (right[0] && right[2]) return 'monoclinic';
  return 'triclinic';
}

/** Reciprocal metric: 1/d² = m · [h², k², l², 2kl, 2hl, 2hk]. */
export function reciprocalMetric(s: CrystalStructure): number[] {
  const [ca, cb, cg] = [s.alpha, s.beta, s.gamma].map((v) => Math.cos(v * RAD));
  const [sa, sb, sg] = [s.alpha, s.beta, s.gamma].map((v) => Math.sin(v * RAD));
  const v2 = 1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg;
  return [
    sa * sa / (s.a * s.a * v2),
    sb * sb / (s.b * s.b * v2),
    sg * sg / (s.c * s.c * v2),
    (cb * cg - ca) / (s.b * s.c * v2),
    (ca * cg - cb) / (s.a * s.c * v2),
    (ca * cb - cg) / (s.a * s.b * v2),
  ];
}

export interface Reflection {
  /** One of the planes that share this line. */
  hkl: [number, number, number];
  /** [h², k², l², 2kl, 2hl, 2hk], to find the line again when the cell changes. */
  form: number[];
  /** |F|² added up over all planes that share the line, vibration included. */
  strength: number;
}

/** Planes that keep the same spacing however the cell of this shape changes. */
function family(system: System, h: number, k: number, l: number): string {
  switch (system) {
    case 'cubic': return `${h * h + k * k + l * l}`;
    case 'tetragonal': return `${h * h + k * k},${l * l}`;
    case 'hexagonal': return `${h * h + h * k + k * k},${l * l}`;
    case 'rhombohedral': return `${h * h + k * k + l * l},${h * k + k * l + h * l}`;
    case 'orthorhombic': return `${h * h},${k * k},${l * l}`;
    case 'monoclinic': return `${h * h},${k * k},${l * l},${h * l}`;
    default: return `${h * h},${k * k},${l * l},${h * k},${k * l},${h * l}`;
  }
}

export const inverseSquare = (metric: readonly number[], form: readonly number[]) => {
  let sum = 0;
  for (let i = 0; i < 6; i++) sum += metric[i] * form[i];
  return sum;
};

/** Every line with a spacing of at least `dMin` Å that this structure gives. */
export function reflectionsOf(structure: CrystalStructure, dMin: number): Reflection[] {
  const system = systemOf(structure);
  const metric = reciprocalMetric(structure);
  const atoms = atomsInCell(structure);
  const limit = 1 / (dMin * dMin);
  const [H, K, L] = [structure.a, structure.b, structure.c].map((v) => Math.ceil(v / dMin));
  if ((2 * H + 1) * (2 * K + 1) * (L + 1) > MAX_INDICES) throw new Error('This unit cell is too large for the range of angles. Refine a smaller range.');

  const lines = new Map<string, Reflection>();
  for (let l = 0; l <= L; l++) {
    for (let k = l === 0 ? 0 : -K; k <= K; k++) {
      // (h k l) and its opposite are equal, so half of them are enough.
      for (let h = l === 0 && k === 0 ? 1 : -H; h <= H; h++) {
        const form = [h * h, k * k, l * l, 2 * k * l, 2 * h * l, 2 * h * k];
        const inv = inverseSquare(metric, form);
        if (inv > limit) continue;
        const s2 = inv / 4;
        const factors = new Map<string, number>();
        let re = 0;
        let im = 0;
        for (const atom of atoms) {
          let f = factors.get(atom.symbol);
          if (f === undefined) factors.set(atom.symbol, (f = scatteringFactor(atom.symbol, s2)));
          const size = f * atom.occupancy * Math.exp(-(atom.B_iso ?? 0) * s2);
          const phase = 2 * Math.PI * (h * atom.x + k * atom.y + l * atom.z);
          re += size * Math.cos(phase);
          im += size * Math.sin(phase);
        }
        const strength = 2 * (re * re + im * im);
        const key = family(system, h, k, l);
        const known = lines.get(key);
        if (known) known.strength += strength;
        else lines.set(key, { hkl: [h, k, l], form, strength });
      }
    }
  }
  const all = [...lines.values()];
  const strongest = all.reduce((m, r) => Math.max(m, r.strength), 0);
  return all.filter((r) => r.strength > 1e-7 * strongest);
}

/** Lorentz and polarization factor of a powder diffractometer without a monochromator. */
export function lorentzPolarization(twoTheta: number): number {
  const theta = (twoTheta / 2) * RAD;
  return (1 + Math.cos(2 * theta) ** 2) / (Math.sin(theta) ** 2 * Math.cos(theta));
}

export interface PatternLine {
  hkl: [number, number, number];
  twoTheta: number;
  /** Integrated intensity, on no particular scale. */
  intensity: number;
}

/** Positions and intensities of all lines between two angles, lowest angle first. */
export function patternLines(structure: CrystalStructure, wavelength: number, from: number, to: number): PatternLine[] {
  const metric = reciprocalMetric(structure);
  return reflectionsOf(structure, wavelength / (2 * Math.sin((Math.min(to, 179.9) / 2) * RAD)))
    .map((r) => {
      const twoTheta = (2 * Math.asin(Math.min(1, (wavelength / 2) * Math.sqrt(inverseSquare(metric, r.form))))) / RAD;
      return { hkl: r.hkl, twoTheta, intensity: r.strength * lorentzPolarization(twoTheta) };
    })
    .filter((line) => line.twoTheta >= from && line.twoTheta <= to)
    .sort((a, b) => a.twoTheta - b.twoTheta);
}
