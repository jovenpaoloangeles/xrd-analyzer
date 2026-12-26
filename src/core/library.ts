import raw from './data/library.json';
import { findSpaceGroup } from './symmetry';
import type { Cell, Structure } from './types';

type Entry = [string, string, string, number[], (string | number)[][]];

const cellOf = (n: number, p: number[]): Cell => {
  const right = { alpha: 90, beta: 90, gamma: 90 };
  if (n >= 195) return { a: p[0], b: p[0], c: p[0], ...right };
  if (n >= 143) return { a: p[0], b: p[0], c: p[1], alpha: 90, beta: 90, gamma: 120 };
  if (n >= 75) return { a: p[0], b: p[0], c: p[1], ...right };
  return { a: p[0], b: p[1], c: p[2], ...right, beta: p[3] ?? 90 };
};

let cache: Structure[] | null = null;

/** Common phases, with room-temperature cells and coordinates. */
export function phaseLibrary(): Structure[] {
  cache ??= (raw as Entry[]).map(([name, formula, sg, cell, atoms]) => {
    const g = findSpaceGroup(sg);
    if (!g) throw new Error(`Unknown space group ${sg}`);
    return {
      name,
      formula,
      cell: cellOf(g.number, cell),
      spaceGroup: g.name,
      number: g.number,
      ops: g.ops,
      atoms: atoms.map(([symbol, x, y, z, occ], i) => ({
        label: `${symbol}${i + 1}`,
        symbol: String(symbol),
        x: Number(x),
        y: Number(y),
        z: Number(z),
        occupancy: occ === undefined ? 1 : Number(occ),
      })),
      warnings: [],
    };
  });
  return cache;
}
