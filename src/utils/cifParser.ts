import type { AtomSite, CrystalStructure } from '../types';
import { isElement } from './scatteringFactors';

/** Splits a CIF into words. Quotes and ;-blocks keep their spaces; # starts a comment. */
function words(content: string): { text: string; quoted: boolean }[] {
  const out: { text: string; quoted: boolean }[] = [];
  const lines = content.split(/\r\n|\n|\r/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(';')) {
      const block = [lines[i].slice(1)];
      while (++i < lines.length && !lines[i].startsWith(';')) block.push(lines[i]);
      out.push({ text: block.join('\n').trim(), quoted: true });
      continue;
    }
    // A quote ends only before a space, so that O5' and similar labels survive.
    for (const m of lines[i].matchAll(/'((?:[^']|'(?=\S))*)'(?=\s|$)|"((?:[^"]|"(?=\S))*)"(?=\s|$)|(#.*)|(\S+)/g)) {
      if (m[3] !== undefined) break;
      out.push(m[4] !== undefined ? { text: m[4], quoted: false } : { text: m[1] ?? m[2], quoted: true });
    }
  }
  return out;
}

/** 5.4307(2) is 5.4307; "." and "?" mean not given. */
const number = (text: string | undefined) => (text === undefined ? NaN : parseFloat(text.replace(/\(.*?\)/, '')));

/** "Si4+", "SI1" and "Si" are all silicon. */
function element(text: string): string {
  const letters = text.match(/^[A-Za-z]{1,2}/)?.[0] ?? '';
  const two = letters.charAt(0).toUpperCase() + letters.slice(1).toLowerCase();
  if (two === 'D') return 'H';
  return isElement(two) ? two : two.charAt(0);
}

const OPERATIONS = ['_symmetry_equiv_pos_as_xyz', '_space_group_symop_operation_xyz', '_space_group_symop.operation_xyz'];

export const parseCIF = (content: string): CrystalStructure => {
  const list = words(content);
  const single = new Map<string, string>();
  const atoms: AtomSite[] = [];
  let symmetry: string[] = [];
  const keyword = (w: { text: string; quoted: boolean }) => !w.quoted && (/^(_|loop_|data_|save_|global_)/i.test(w.text));

  for (let i = 0; i < list.length; ) {
    const word = list[i];
    if (!word.quoted && /^loop_$/i.test(word.text)) {
      i++;
      const tags: string[] = [];
      while (i < list.length && !list[i].quoted && list[i].text.startsWith('_')) tags.push(list[i++].text.toLowerCase());
      const values: string[] = [];
      while (i < list.length && !keyword(list[i])) values.push(list[i++].text);
      if (tags.length === 0) continue;
      const operation = tags.findIndex((t) => OPERATIONS.includes(t));
      const at = (name: string) => tags.indexOf(`_atom_site_${name}`);
      for (let row = 0; row + tags.length <= values.length; row += tags.length) {
        const cell = (column: number) => (column < 0 ? undefined : values[row + column]);
        if (operation >= 0) symmetry.push(cell(operation)!);
        if (at('fract_x') < 0) continue;
        const label = cell(at('label')) ?? cell(at('type_symbol')) ?? '';
        const u = number(cell(at('u_iso_or_equiv')));
        const b = number(cell(at('b_iso_or_equiv')));
        const occupancy = number(cell(at('occupancy')));
        atoms.push({
          label,
          symbol: element(cell(at('type_symbol')) ?? label),
          x: number(cell(at('fract_x'))),
          y: number(cell(at('fract_y'))),
          z: number(cell(at('fract_z'))),
          occupancy: Number.isFinite(occupancy) ? occupancy : 1,
          B_iso: Number.isFinite(b) ? b : Number.isFinite(u) ? 8 * Math.PI ** 2 * u : undefined,
        });
      }
    } else if (!word.quoted && word.text.startsWith('_') && i + 1 < list.length && !keyword(list[i + 1])) {
      single.set(word.text.toLowerCase(), list[i + 1].text);
      i += 2;
    } else {
      i++;
    }
  }

  if (symmetry.length === 0) symmetry = OPERATIONS.flatMap((name) => single.get(name) ?? []);
  const value = (name: string, missing = NaN) => {
    const n = number(single.get(name));
    return Number.isFinite(n) ? n : missing;
  };
  const structure: CrystalStructure = {
    a: value('_cell_length_a'),
    b: value('_cell_length_b'),
    c: value('_cell_length_c'),
    alpha: value('_cell_angle_alpha', 90),
    beta: value('_cell_angle_beta', 90),
    gamma: value('_cell_angle_gamma', 90),
    spaceGroup: single.get('_symmetry_space_group_name_h-m') ?? single.get('_space_group_name_h-m_alt'),
    symmetry,
    atoms: atoms.filter((atom) => [atom.x, atom.y, atom.z].every(Number.isFinite)),
  };
  if (!(structure.a > 0 && structure.b > 0 && structure.c > 0)) throw new Error('This file has no cell lengths, so it is not a crystal structure in CIF format.');
  if (structure.atoms.length === 0) throw new Error('This CIF file lists no atom positions.');
  const unknown = structure.atoms.find((atom) => !isElement(atom.symbol));
  if (unknown) throw new Error(`The atom “${unknown.label}” is not an element this can calculate with.`);
  return structure;
};

/** One part of a symmetry operation, such as "-x+1/2", as [x, y, z, constant]. */
function part(text: string): number[] {
  const out = [0, 0, 0, 0];
  for (const m of text.replace(/\s/g, '').matchAll(/([+-]?)(?:(\d+)\/(\d+)|(\d*\.\d+|\d+))?\*?([xyz]?)/gi)) {
    if (m[0] === '') continue;
    const size = (m[1] === '-' ? -1 : 1) * (m[2] ? Number(m[2]) / Number(m[3]) : m[4] ? Number(m[4]) : 1);
    out[m[5] ? 'xyz'.indexOf(m[5].toLowerCase()) : 3] += size;
  }
  return out;
}

const wrap = (v: number) => ((v % 1) + 1) % 1;
const apart = (a: number, b: number) => Math.abs(((a - b + 1.5) % 1) - 0.5);

/** Every atom in the unit cell: the listed ones, repeated by the symmetry operations. */
export function atomsInCell(structure: CrystalStructure): AtomSite[] {
  const operations = (structure.symmetry?.length ? structure.symmetry : ['x,y,z']).map((o) => o.split(',').map(part)).filter((o) => o.length === 3);
  return structure.atoms.flatMap((atom) => {
    const copies: AtomSite[] = [];
    for (const operation of operations) {
      const [x, y, z] = operation.map((p) => wrap(p[0] * atom.x + p[1] * atom.y + p[2] * atom.z + p[3]));
      // An atom on a symmetry element lands on itself. CIF files round 1/3 to 0.3333.
      if (!copies.some((c) => apart(c.x, x) < 0.002 && apart(c.y, y) < 0.002 && apart(c.z, z) < 0.002)) copies.push({ ...atom, x, y, z });
    }
    return copies;
  });
}
