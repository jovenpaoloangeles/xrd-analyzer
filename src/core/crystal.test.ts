import { cellConstraint, density, expandAtoms, formulaOf, powderLines, structureFactor2, uniqueReflections } from './crystal';
import { elementOf, parseCIF } from './cif';
import { phaseLibrary } from './library';
import { RADIATIONS } from './radiation';
import { closeGroup, findSpaceGroup, formatOp, identifyGroup, parseOp } from './symmetry';
import siliconCif from '../../public/samples/Silicon.cif?raw';

const phase = (name: string) => phaseLibrary().find((p) => p.name === name)!;

describe('symmetry', () => {
  it('reads and writes operations', () => {
    expect(formatOp(parseOp("'-x+1/2, y-1/4, x-y+2/3'"))).toBe('-x+1/2,y+3/4,x-y+2/3');
    expect(formatOp(parseOp('1/2+X,-Y,0.25-Z'))).toBe('x+1/2,-y,-z+1/4');
    expect(() => parseOp('x,y')).toThrow();
    expect(() => parseOp('x,y,q')).toThrow();
  });
  it.each([['F m -3 m', 192, 225], ['P21/c', 4, 14], ['R-3c', 36, 167], ['P 63/m m c', 24, 194], ['F d -3 m :1', 192, 227], ['F d -3 m S', 192, 227], ['P -1', 2, 2]])('knows %s', (name, order, number) => {
    const g = findSpaceGroup(name)!;
    expect(g.ops).toHaveLength(order);
    expect(g.number).toBe(number);
  });
  it('names a group from its operations and rejects nonsense', () => {
    expect(identifyGroup(findSpaceGroup('P n m a')!.ops)?.number).toBe(62);
    expect(findSpaceGroup('P 99 z')).toBeNull();
    expect(() => closeGroup(['x+y,y,z'])).not.toThrow(); // closes modulo the lattice
  });
});

describe('structures', () => {
  // d-spacings and |F|² (no anomalous dispersion, B = 0.5) computed independently with gemmi 0.7.5
  it.each([
    ['Quartz', 1, 0, 0, 4.25513, 259.06], ['Quartz', 0, 1, 1, 3.34342, 1525.63], ['Quartz', 1, 0, 1, 3.34342, 656.53], ['Quartz', 1, 1, 2, 1.81788, 566.88],
    ['Tenorite', 1, 1, 0, 2.74992, 413.65], ['Tenorite', 0, 0, 2, 2.52893, 4959.33], ['Tenorite', 1, 1, 1, 2.32171, 10008.71], ['Tenorite', -1, 1, 1, 2.52264, 6670.51],
  ])('%s %i%i%i agrees with gemmi', (name, h, k, l, d, f2) => {
    const s = phase(name as string);
    const line = powderLines(s, RADIATIONS[0], 5, 90).find((r) => Math.abs(r.d - (d as number)) < 1e-4);
    expect(line).toBeDefined();
    expect(structureFactor2(expandAtoms(s), h as number, k as number, l as number, 1 / (4 * (d as number) ** 2)) / (f2 as number)).toBeCloseTo(1, 2);
  });
  it('gives silicon its allowed lines only', () => {
    expect(powderLines(phase('Silicon'), RADIATIONS[0], 10, 90).map((r) => [`${r.h}${r.k}${r.l}`, +r.angle.toFixed(1), r.multiplicity])).toEqual([
      ['111', 28.4, 8], ['220', 47.3, 12], ['311', 56.1, 24], ['400', 69.1, 6], ['331', 76.4, 24], ['422', 88, 24],
    ]);
  });
  it('counts rhombohedral reflections', () => expect(uniqueReflections(phase('Corundum'), 3.4).find((r) => r.l === 2)?.orbit).toHaveLength(6));
  it.each([['Gold', 19.28], ['Quartz', 2.65], ['Calcite', 2.71], ['Hydroxyapatite', 3.15], ['Aragonite', 2.93]])('%s has the right density', (n, rho) => {
    expect(density(phase(n as string))).toBeCloseTo(rho as number, 1);
  });
  it('writes formulas', () => {
    expect(formulaOf(phase('Corundum'))).toBe('Al2O3');
    expect(formulaOf(phase('Hydroxyapatite'))).toBe('Ca5P3O13');
  });
  it('ties cell parameters by crystal system', () => {
    expect(cellConstraint(phase('Gold')).apply([5])).toMatchObject({ a: 5, b: 5, c: 5 });
    expect(cellConstraint(phase('Quartz')).free).toEqual(['a', 'c']);
    expect(cellConstraint(phase('Tenorite')).free).toEqual(['a', 'b', 'c', 'beta']);
  });
});

describe('parseCIF', () => {
  it('expands symmetry from the space group name', () => {
    const s = parseCIF(siliconCif);
    expect(s.name).toBe('Silicon');
    expect(expandAtoms(s)[0].positions).toHaveLength(8);
    expect(density(s)).toBeCloseTo(2.33, 2);
    expect(s.warnings).toEqual([]);
  });
  it('reads quotes, text blocks, errors, U values, charges and several loops', () => {
    const s = parseCIF(`data_x
_chemical_name_mineral 'Test ''stuff'
_publ_text
;
loop_
_cell_length_a 99
;
_cell_length_a 4.2112(3)
_cell_length_b 4.2112(3)  # comment
_cell_length_c 4.2112(3)
_space_group_IT_number 225
loop_
_space_group_symop_id
_space_group_symop_operation_xyz
${findSpaceGroup('F m -3 m')!.ops.map((o, i) => `${i + 1} '${o}'`).join('\n')}
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x _atom_site_fract_y _atom_site_fract_z
_atom_site_U_iso_or_equiv
Mg1 Mg2+ 0 0 0 0.005
O1 O2- 0.5 0.5
0.5 0.006(1)
X ? ? ? ? .
loop_
_other_a
_other_b
1 2
`);
    expect(s.cell.a).toBe(4.2112);
    expect(s.number).toBe(225);
    expect(s.atoms.map((a) => a.symbol)).toEqual(['Mg', 'O']);
    expect(s.atoms[0].b).toBeCloseTo(0.395, 2);
    expect(formulaOf(s)).toBe('MgO');
    expect(s.warnings).toHaveLength(1);
  });
  it('warns when a setting had to be assumed', () => expect(parseCIF(siliconCif.replace(' :1', '')).warnings[0]).toMatch(/several settings/));
  it('explains what is missing', () => {
    expect(() => parseCIF('hello')).toThrow(/cell length a/);
    expect(() => parseCIF(siliconCif.split('loop_')[0])).toThrow(/no atoms/);
  });
  it('reads element symbols', () => expect(['Si4+', 'O2-', 'CA', 'Fe1', 'D', '??'].map(elementOf)).toEqual(['Si', 'O', 'Ca', 'Fe', 'H', null]));
});
