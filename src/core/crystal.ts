import elements from './data/elements.json';
import { parseOp } from './symmetry';
import type { Cell, Radiation, Reflection, Structure } from './types';

const RAD = Math.PI / 180;
type ElementData = { w: number; f: number[]; d: Record<string, number[]> };
const table = elements as unknown as Record<string, ElementData>;

export const cellVolume = ({ a, b, c, alpha, beta, gamma }: Cell) => {
  const [x, y, z] = [alpha, beta, gamma].map((v) => Math.cos(v * RAD));
  return a * b * c * Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z + 2 * x * y * z));
};

/** Coefficients [h², k², l², kl, hl, hk] of 1/d². */
export function reciprocalMetric(cell: Cell): number[] {
  const { a, b, c } = cell;
  const [ca, cb, cg] = [cell.alpha, cell.beta, cell.gamma].map((v) => Math.cos(v * RAD));
  const v2 = 1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg;
  return [
    (1 - ca * ca) / (a * a * v2),
    (1 - cb * cb) / (b * b * v2),
    (1 - cg * cg) / (c * c * v2),
    (2 * (cb * cg - ca)) / (b * c * v2),
    (2 * (ca * cg - cb)) / (a * c * v2),
    (2 * (ca * cb - cg)) / (a * b * v2),
  ];
}

export const inverseD2 = (m: number[], h: number, k: number, l: number) =>
  m[0] * h * h + m[1] * k * k + m[2] * l * l + m[3] * k * l + m[4] * h * l + m[5] * h * k;

export interface FullAtom {
  symbol: string;
  occupancy: number;
  b: number;
  positions: number[][];
}

/** Apply every symmetry operation to each site and drop coinciding copies. */
export function expandAtoms(s: Structure, defaultB = 0.5): FullAtom[] {
  const ops = s.ops.map(parseOp);
  return s.atoms.map((atom) => {
    const at = [atom.x, atom.y, atom.z];
    const positions: number[][] = [];
    for (const { r, t } of ops) {
      const p = [0, 1, 2].map((i) => {
        const v = r[3 * i] * at[0] + r[3 * i + 1] * at[1] + r[3 * i + 2] * at[2] + t[i] / 24;
        return v - Math.floor(v);
      });
      const same = (q: number[]) => q.every((v, i) => Math.abs(v - p[i] - Math.round(v - p[i])) < 0.005);
      if (!positions.some(same)) positions.push(p);
    }
    return { symbol: atom.symbol, occupancy: atom.occupancy, b: atom.b ?? defaultB, positions };
  });
}

/** Mass of the cell contents in g/mol. */
export const cellMass = (atoms: FullAtom[]) =>
  atoms.reduce((s, a) => s + a.occupancy * a.positions.length * table[a.symbol].w, 0);

export const density = (s: Structure) => (cellMass(expandAtoms(s)) * 1.66053907) / cellVolume(s.cell);

/** Hill formula of the cell contents, reduced to the smallest whole ratio when there is one. */
export function formulaOf(s: Structure): string {
  const n = new Map<string, number>();
  for (const a of expandAtoms(s)) n.set(a.symbol, (n.get(a.symbol) ?? 0) + a.occupancy * a.positions.length);
  const counts = [...n.values()];
  const whole = counts.every((v) => Math.abs(v - Math.round(v)) < 1e-3);
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = whole ? counts.map(Math.round).reduce(gcd) || 1 : 1;
  return [...n].map(([e, v]) => (v / g === 1 ? e : `${e}${+(v / g).toFixed(2)}`)).join('');
}

export interface HKL {
  h: number;
  k: number;
  l: number;
  /** Symmetry-equivalent indices, Friedel mates included; its length is the multiplicity. */
  orbit: number[][];
}

/** Unique reflections with d above dMin, in no particular order. */
export function uniqueReflections(s: Structure, dMin: number, dMax = Infinity): HKL[] {
  const m = reciprocalMetric(s.cell);
  const rotations = [...new Map(s.ops.map((o) => parseOp(o).r).map((r) => [r.join(), r])).values()];
  const [H, K, L] = [s.cell.a, s.cell.b, s.cell.c].map((v) => Math.floor(v / dMin));
  if ((2 * H + 1) * (2 * K + 1) * (2 * L + 1) > 3e6) throw new Error('This cell is too large for the selected range.');
  const max = 1 / (dMin * dMin);
  const min = 1 / (dMax * dMax);
  const seen = new Set<number>();
  const id = (h: number, k: number, l: number) => ((h + 512) * 1024 + k + 512) * 1024 + l + 512;
  const out: HKL[] = [];
  for (let h = H; h >= -H; h--)
    for (let k = K; k >= -K; k--)
      for (let l = L; l >= -L; l--) {
        const q = inverseD2(m, h, k, l);
        if (q > max || q < min || q === 0 || seen.has(id(h, k, l))) continue;
        const orbit = new Map<number, number[]>();
        for (const r of rotations)
          for (const sign of [1, -1]) {
            const e = [0, 1, 2].map((j) => sign * (h * r[j] + k * r[3 + j] + l * r[6 + j]));
            orbit.set(id(e[0], e[1], e[2]), e);
          }
        orbit.forEach((_, key) => seen.add(key));
        const members = [...orbit.values()];
        // Name the set by the member with the fewest negative indices: 110 rather than 2-10.
        const negatives = (e: number[]) => e.filter((v) => v < 0).length;
        const [a, b, c] = members.reduce((m, e) => (negatives(e) < negatives(m) ? e : m));
        out.push({ h: a, k: b, l: c, orbit: members });
      }
  return out;
}

/** |F|² averaged over a Friedel pair. `s2` is (sin θ / λ)². */
export function structureFactor2(atoms: FullAtom[], h: number, k: number, l: number, s2: number, anode?: string, extraB = 0): number {
  let ar = 0, ai = 0, br = 0, bi = 0;
  for (const a of atoms) {
    const e = table[a.symbol];
    let f = e.f[8];
    for (let i = 0; i < 4; i++) f += e.f[i] * Math.exp(-e.f[4 + i] * s2);
    const [f1, f2] = (anode && e.d[anode]) || [0, 0];
    const t = a.occupancy * Math.exp(-(a.b + extraB) * s2);
    let c = 0, s = 0;
    for (const p of a.positions) {
      const ph = 2 * Math.PI * (h * p[0] + k * p[1] + l * p[2]);
      c += Math.cos(ph);
      s += Math.sin(ph);
    }
    const re = (f + f1) * t;
    const im = f2 * t;
    ar += re * c - im * s;
    ai += re * s + im * c;
    br += re * c + im * s;
    bi += -re * s + im * c;
  }
  return (ar * ar + ai * ai + br * br + bi * bi) / 2;
}

/** Lorentz-polarisation factor for Bragg–Brentano powder data without a monochromator. */
export const lorentzPolarization = (angle: number) => {
  const t = (angle / 2) * RAD;
  return (1 + Math.cos(2 * t) ** 2) / (Math.sin(t) ** 2 * Math.cos(t));
};

/** Calculated powder lines between two angles, sorted by angle, absences removed. */
export function powderLines(s: Structure, radiation: Radiation, min: number, max: number): Reflection[] {
  const lambda = radiation.ka1;
  const dMin = lambda / (2 * Math.sin(Math.min(max, 179) * RAD / 2));
  const dMax = min > 0 ? lambda / (2 * Math.sin((min * RAD) / 2)) : Infinity;
  const metric = reciprocalMetric(s.cell);
  const atoms = expandAtoms(s);
  const lines = uniqueReflections(s, dMin, dMax).map(({ h, k, l, orbit }) => {
    const q = inverseD2(metric, h, k, l);
    const d = 1 / Math.sqrt(q);
    const angle = (2 * Math.asin(Math.min(1, lambda / (2 * d)))) / RAD;
    const f2 = structureFactor2(atoms, h, k, l, q / 4, radiation.anode);
    return { h, k, l, d, angle, multiplicity: orbit.length, f2, relative: f2 * orbit.length * lorentzPolarization(angle) };
  });
  const top = lines.reduce((m, r) => Math.max(m, r.relative), 0);
  return lines
    .map((r) => ({ ...r, relative: top ? (100 * r.relative) / top : 0 }))
    .filter((r) => r.relative > 1e-4)
    .sort((a, b) => a.angle - b.angle);
}

export type CellKey = keyof Cell;

/**
 * Independent cell parameters and how the others follow from them.
 * Angles of a triclinic cell that are exactly 90 or 120 are left alone.
 */
export function cellConstraint(s: Structure): { free: CellKey[]; apply: (v: number[]) => Cell } {
  const c = s.cell;
  const n = s.number;
  const make = (free: CellKey[], tie: (q: Cell) => Cell = (q) => q) => ({
    free,
    apply: (v: number[]) => tie({ ...c, ...Object.fromEntries(free.map((k, i) => [k, v[i]])) }),
  });
  if (n >= 195) return make(['a'], (q) => ({ ...q, b: q.a, c: q.a }));
  if (n >= 143 && Math.abs(c.gamma - 120) > 0.01)
    return make(['a', 'alpha'], (q) => ({ ...q, b: q.a, c: q.a, beta: q.alpha, gamma: q.alpha }));
  if (n >= 75) {
    return make(['a', 'c'], (q) => ({ ...q, b: q.a }));
  }
  if (n >= 16) return make(['a', 'b', 'c']);
  const angles = (['alpha', 'beta', 'gamma'] as const).filter((k) => c[k] !== 90 && c[k] !== 120);
  return make(['a', 'b', 'c', ...angles]);
}
