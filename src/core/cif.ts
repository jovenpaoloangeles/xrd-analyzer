import { closeGroup, findSpaceGroup, identifyGroup } from './symmetry';
import type { AtomSite, Structure } from './types';
import elements from './data/elements.json';

/** Split CIF text into tokens, honouring quotes, comments and ;-delimited text blocks. */
function tokenize(text: string): { v: string; quoted: boolean }[] {
  const out: { v: string; quoted: boolean }[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(';')) {
      const block = [lines[i].slice(1)];
      while (++i < lines.length && !lines[i].startsWith(';')) block.push(lines[i]);
      out.push({ v: block.join('\n').trim(), quoted: true });
      continue;
    }
    for (const m of lines[i].matchAll(/'((?:[^']|'(?=\S))*)'(?=\s|$)|"((?:[^"]|"(?=\S))*)"(?=\s|$)|(#.*)|(\S+)/g)) {
      if (m[3] !== undefined) break;
      if (m[4] !== undefined) out.push({ v: m[4], quoted: false });
      else out.push({ v: m[1] ?? m[2], quoted: true });
    }
  }
  return out;
}

const num = (s: string | undefined): number | undefined => {
  if (s === undefined || s === '.' || s === '?') return undefined;
  const v = Number(s.replace(/\(\d*\)?$/, ''));
  return Number.isFinite(v) ? v : undefined;
};

/** "Si4+", "Fe1", "O2-" → element symbol. */
export function elementOf(text: string): string | null {
  const m = /^([A-Za-z])([A-Za-z]?)/.exec(text);
  if (!m) return null;
  const two = m[1].toUpperCase() + m[2].toLowerCase();
  const one = m[1].toUpperCase();
  if (m[2] && two in elements) return two;
  if (one === 'D') return 'H';
  return one in elements ? one : null;
}

export function parseCIF(text: string, fallbackName = 'Structure'): Structure {
  const tokens = tokenize(text);
  const tags = new Map<string, string>();
  const loops: { heads: string[]; rows: string[][] }[] = [];
  const special = (t?: { v: string; quoted: boolean }) => !t || (!t.quoted && /^(_|loop_|data_|save_|stop_|global_)/i.test(t.v));
  let block = '';
  let done = false;
  for (let i = 0; i < tokens.length && !done; ) {
    const t = tokens[i];
    if (!t.quoted && /^data_/i.test(t.v)) {
      // Only the first block that holds a unit cell is used.
      if (tags.has('_cell_length_a')) done = true;
      else {
        tags.clear();
        loops.length = 0;
        block = t.v.slice(5);
      }
      i++;
    } else if (!t.quoted && /^loop_$/i.test(t.v)) {
      i++;
      const heads: string[] = [];
      while (tokens[i] && !tokens[i].quoted && tokens[i].v.startsWith('_')) heads.push(tokens[i++].v.toLowerCase().replace(/\./g, '_'));
      const values: string[] = [];
      while (!special(tokens[i])) values.push(tokens[i++].v);
      const rows: string[][] = [];
      if (heads.length) for (let k = 0; k + heads.length <= values.length; k += heads.length) rows.push(values.slice(k, k + heads.length));
      loops.push({ heads, rows });
    } else if (!t.quoted && t.v.startsWith('_')) {
      if (!special(tokens[i + 1])) {
        tags.set(t.v.toLowerCase().replace(/\./g, '_'), tokens[i + 1].v);
        i += 2;
      } else i++;
    } else i++;
  }

  const tag = (...names: string[]) => names.map((n) => tags.get(n)).find((v) => v !== undefined && v !== '?' && v !== '.');
  const length = (n: string) => {
    const v = num(tags.get(`_cell_length_${n}`));
    if (!v || v <= 0) throw new Error(`The CIF has no valid cell length ${n}.`);
    return v;
  };
  const angle = (n: string) => {
    const v = num(tags.get(`_cell_angle_${n}`)) ?? 90;
    if (!(v > 0 && v < 180)) throw new Error(`The CIF has an invalid cell angle ${n}.`);
    return v;
  };
  const cell = { a: length('a'), b: length('b'), c: length('c'), alpha: angle('alpha'), beta: angle('beta'), gamma: angle('gamma') };
  const warnings: string[] = [];

  const opHeads = ['_space_group_symop_operation_xyz', '_symmetry_equiv_pos_as_xyz'];
  const opLoop = loops.find((l) => l.heads.some((h) => opHeads.includes(h)));
  const listed = opLoop
    ? opLoop.rows.map((r) => r[opLoop.heads.findIndex((h) => opHeads.includes(h))])
    : [tag(...opHeads)].filter((v): v is string => !!v);
  const name = tag('_space_group_name_h-m_alt', '_symmetry_space_group_name_h-m', '_space_group_name_h-m_full');
  const number = num(tag('_space_group_it_number', '_symmetry_int_tables_number'));
  let group: { number: number; name: string; ops: string[] };
  if (listed.length) {
    const ops = closeGroup(listed);
    const known = identifyGroup(ops);
    group = { ops, number: known?.number ?? number ?? 1, name: known?.name ?? name ?? 'Unnamed setting' };
  } else {
    const found = (name && findSpaceGroup(name)) || (number && findSpaceGroup(number)) || null;
    if (found) {
      group = found;
      if ('ambiguous' in found && found.ambiguous)
        warnings.push(`The CIF lists no symmetry operations and ${name} has several settings; ${found.name} was assumed.`);
    } else {
      group = { ops: ['x,y,z'], number: 1, name: 'P 1' };
      warnings.push(name ? `Space group "${name}" is not known; P 1 was used.` : 'The CIF gives no space group; P 1 was used.');
    }
  }

  const atomLoop = loops.find((l) => l.heads.includes('_atom_site_fract_x'));
  if (!atomLoop?.rows.length) throw new Error('The CIF lists no atoms with fractional coordinates.');
  const col = (r: string[], n: string) => {
    const i = atomLoop.heads.indexOf(`_atom_site_${n}`);
    return i < 0 ? undefined : r[i];
  };
  const atoms: AtomSite[] = [];
  for (const r of atomLoop.rows) {
    const label = col(r, 'label') ?? col(r, 'type_symbol') ?? '?';
    const symbol = elementOf(col(r, 'type_symbol') ?? '') ?? elementOf(label);
    const [x, y, z] = ['fract_x', 'fract_y', 'fract_z'].map((n) => num(col(r, n)));
    if (!symbol || x === undefined || y === undefined || z === undefined) {
      warnings.push(`Atom "${label}" was skipped: its element or position could not be read.`);
      continue;
    }
    const u = num(col(r, 'u_iso_or_equiv'));
    const b = num(col(r, 'b_iso_or_equiv')) ?? (u === undefined ? undefined : 8 * Math.PI ** 2 * u);
    atoms.push({ label, symbol, x, y, z, occupancy: num(col(r, 'occupancy')) ?? 1, ...(b !== undefined && b >= 0 ? { b } : {}) });
  }
  if (!atoms.length) throw new Error('No atom in the CIF could be read.');

  return {
    name: tag('_chemical_name_mineral', '_chemical_name_common', '_chemical_name_systematic') ?? (block && !/^\d+$/.test(block) ? block : fallbackName),
    formula: tag('_chemical_formula_sum')?.replace(/\s+/g, ' '),
    cell,
    spaceGroup: group.name,
    number: group.number,
    ops: group.ops,
    atoms,
    warnings,
  };
}
