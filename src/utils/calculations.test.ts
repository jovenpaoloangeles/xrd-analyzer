/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import siliconFile from '../../Silicon.cif?raw';
import goldFile from '../../Gold.txt?raw';
import anatase from '../fixtures/anatase.cif?raw';
import corundum from '../fixtures/corundum.cif?raw';
import silicon from '../fixtures/Si.cif?raw';
import zirconia from '../fixtures/ZrO2.cif?raw';
import reference from '../fixtures/pymatgen.json';
import type { ProcessingParams } from '../types';
import { subtractBackground } from './backgroundSubtraction';
import { atomsInCell, parseCIF } from './cifParser';
import { findPeaks, parseCSV } from './dataProcessing';
import { kAlpha2Distance } from './kAlpha';
import { crystalliteSize } from './peakDetection';
import { refine } from './rietveld';
import { patternLines } from './xrdSimulator';

const WAVELENGTH = 1.540598;
const params = (peaks: Partial<ProcessingParams['peaks']> = {}): ProcessingParams => ({
  smoothing: { enabled: false, windowSize: 5, polynomialOrder: 2 },
  background: { enabled: false, method: 'sliding', windowSize: 5, iterations: 3 },
  peaks: { minHeight: 0.1, minDistance: 0.5, minProminence: 10, instrumentBroadening: 0, wavelength: WAVELENGTH, useMinHeight: false, useMinDistance: false, useMinProminence: false, ...peaks },
  comparison: { mode: 'overlay', offset: 0 },
  rietveld: { enabled: false },
});

/** Repeatable noise. */
function noise(seed: number) {
  let s = seed;
  const u = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}
const angles = Array.from({ length: 3501 }, (_, i) => 20 + i * 0.02);
const gauss = (d: number, w: number) => Math.exp(-4 * Math.log(2) * (d / w) ** 2);
const lorentz = (d: number, w: number) => 1 / (1 + 4 * (d / w) ** 2);
function pattern(peaks: [angle: number, height: number, width: number][], shape = gauss, kAlpha2 = false, seed = 1) {
  const random = noise(seed);
  return angles.map((angle) => {
    const clean = 200 - angle + peaks.reduce((s, [a, h, w]) => s + h * (shape(angle - a, w) + (kAlpha2 ? 0.5 * shape(angle - a - kAlpha2Distance(a), w) : 0)), 0);
    return { angle, intensity: clean + Math.sqrt(clean) * random() };
  });
}

describe('peak widths', () => {
  it.each([['narrow Gaussian', 0.12, gauss], ['wide Gaussian', 0.6, gauss], ['Lorentzian', 0.3, lorentz], ['very wide', 2, lorentz]] as const)('measures %s peaks', (_, width, shape) => {
    const peaks = findPeaks(pattern([[35, 3000, width], [52, 1500, width]], shape), params());
    expect(peaks).toHaveLength(2);
    for (const p of peaks) expect(Math.abs(p.width! / width - 1)).toBeLessThan(0.06);
    expect(peaks[0].angle).toBeCloseTo(35, 1);
  });
  it('does not take Kα2 for width, or for a peak of its own', () => {
    const data = pattern([[30, 4000, 0.15], [75, 3000, 0.15]], gauss, true);
    const peaks = findPeaks(data, params({ kAlpha2: true }));
    expect(peaks.map((p) => p.angle.toFixed(1))).toEqual(['30.0', '75.0']);
    for (const p of peaks) expect(p.width).toBeCloseTo(0.15, 2);
  });
  it('finds no peaks in noise', () => {
    expect(findPeaks(pattern([]), params())).toEqual([]);
  });
  it('leaves the width out when there are too few points to measure it', () => {
    const data = [10, 10, 100, 10, 10].map((intensity, i) => ({ angle: 10 + i, intensity }));
    expect(findPeaks(data, params())).toMatchObject([{ angle: 12 }]);
    expect(findPeaks(data, params())[0].width).toBeUndefined();
  });
  it('handles a pattern from the RRUFF database', () => {
    const peaks = findPeaks(parseCSV(goldFile), params({ useMinHeight: true, minHeight: 0.05 }));
    // Gold: 111, 200, 220, 311, 222.
    expect(peaks.slice(0, 5).map((p) => Math.round(p.angle))).toEqual([38, 45, 65, 78, 82]);
    expect(peaks.every((p) => p.width === undefined || (p.width > 0.05 && p.width < 1))).toBe(true);
  });
});

describe('crystallite size', () => {
  it('gives nanometers', () => {
    // By hand: 0.9 × 0.15406 nm ÷ (0.5° in radians × cos 15°) = 16.45 nm.
    expect(crystalliteSize(30, 0.5, 0, 1.5406, 0)).toBeCloseTo(16.45, 1);
  });
  it('takes off the width of the instrument, by squares for Gaussian and directly for Lorentzian peaks', () => {
    expect(crystalliteSize(30, 0.5, 0, 1.5406, 0.3)).toBeCloseTo(crystalliteSize(30, 0.4, 0, 1.5406, 0)!, 6);
    expect(crystalliteSize(30, 0.5, 1, 1.5406, 0.1)).toBeCloseTo(crystalliteSize(30, 0.4, 1, 1.5406, 0)!, 6);
  });
  it('says nothing when the instrument explains the whole width', () => {
    expect(crystalliteSize(30, 0.1, 0.5, 1.5406, 0.1)).toBeUndefined();
    expect(crystalliteSize(30, 0.08, 0.5, 1.5406, 0.1)).toBeUndefined();
  });
  it('recovers a 12 nm crystal from its pattern', () => {
    const width = (a: number) => (0.9 * 0.1540598) / (12 * Math.cos((a * Math.PI) / 360)) * (180 / Math.PI);
    const peaks = findPeaks(pattern([[30, 4000, width(30)], [60, 3000, width(60)]], lorentz), params());
    for (const p of peaks) expect(Math.abs(p.crystalliteSize! / 12 - 1)).toBeLessThan(0.08);
  });
});

describe('background', () => {
  const curve = (a: number) => 150 + 400 * Math.exp(-(a - 20) / 20);
  const y = angles.map((a) => curve(a) + 2000 * gauss(a - 45, 0.3) + 900 * gauss(a - 70, 0.3));
  it.each(['sliding', 'spline', 'rollingBall'])('%s follows the curve and leaves the peaks', (method) => {
    const { background, corrected } = subtractBackground(angles, y, { enabled: true, method, windowSize: 5, iterations: 3 });
    angles.forEach((a, i) => a > 22 && a < 88 && expect(Math.abs(background[i] - curve(a))).toBeLessThan(55));
    expect(Math.max(...corrected)).toBeGreaterThan(1900);
    expect(corrected.every(Number.isFinite)).toBe(true);
  });
});

describe('CIF files', () => {
  it('fills the cell from the symmetry operations', () => {
    expect(atomsInCell(parseCIF(silicon))).toHaveLength(8);
    const al2o3 = atomsInCell(parseCIF(corundum));
    expect(al2o3.filter((a) => a.symbol === 'Al')).toHaveLength(12);
    expect(al2o3.filter((a) => a.symbol === 'O')).toHaveLength(18);
  });
  it('reads quotes, errors in brackets, charges and vibration', () => {
    const s = parseCIF(`data_x\n_cell_length_a 4.2112(3)\n_cell_length_b 4.2112(3)\n_cell_length_c 4.2112(3)\n_space_group_name_H-M_alt 'F m -3 m' # rock salt\nloop_\n_space_group_symop_operation_xyz\n'x, y, z'\n"-x, y+1/2, z+1/2"\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n_atom_site_U_iso_or_equiv\nMg1 Mg2+ 0 0 0 0.01\nO1 O2- 0.5 0.5 0.5 ?\n`);
    expect(s).toMatchObject({ a: 4.2112, spaceGroup: 'F m -3 m', symmetry: ['x, y, z', '-x, y+1/2, z+1/2'] });
    expect(s.atoms).toMatchObject([{ symbol: 'Mg', occupancy: 1 }, { symbol: 'O', x: 0.5 }]);
    expect(s.atoms[0].B_iso).toBeCloseTo(0.79, 2);
  });
  it('explains a file that is not a structure', () => {
    expect(() => parseCIF('hello')).toThrow(/no cell lengths/);
    expect(() => parseCIF('_cell_length_a 4\n_cell_length_b 4\n_cell_length_c 4')).toThrow(/no atom positions/);
  });
});

describe('calculated pattern against pymatgen', () => {
  it.each([['Si', silicon], ['corundum', corundum], ['ZrO2', zirconia]] as const)('%s', (name, cif) => {
    const mine = patternLines(parseCIF(cif), WAVELENGTH, 10, 120);
    const theirs = reference.lines[name];
    // pymatgen adds up lines that fall together, so compare what lies around each position.
    const near = (list: number[][], at: number) => list.filter(([a]) => Math.abs(a - at) < 0.03).reduce((s, [, i]) => s + i, 0);
    const mineList = mine.map((l) => [l.twoTheta, l.intensity]);
    const [top] = [...theirs].sort((a, b) => b[1] - a[1]);
    const scale = near(mineList, top[0]) / near(theirs, top[0]);
    for (const [at] of theirs) {
      expect(Math.min(...mine.map((l) => Math.abs(l.twoTheta - at)))).toBeLessThan(1e-3);
      expect(Math.abs(near(mineList, at) / scale - near(theirs, at)) / top[1]).toBeLessThan(0.03);
    }
  });
});

describe('Rietveld refinement', () => {
  const { from, step, counts, a, c, zero } = reference.pattern;
  const x = counts.map((_, i) => from + i * step);
  const run = (cif: string, change = {}) => refine({ angles: x, observed: counts, counts, structure: parseCIF(cif), wavelength: WAVELENGTH, kAlpha2: true, ...change });
  it('finds the cell of a pattern made by other code', () => {
    const r = run(anatase);
    expect(Math.abs(r.refinedStructure.a - a)).toBeLessThan(4 * r.cellErrors.a!);
    expect(Math.abs(r.refinedStructure.c - c)).toBeLessThan(4 * r.cellErrors.c!);
    expect(r.cellErrors.a).toBeLessThan(2e-4);
    expect(r.zero).toBeCloseTo(zero, 2);
    expect(r.rwp / r.rexp).toBeLessThan(1.1);
    expect(r.warnings).toEqual([]);
    expect(r.calculatedIntensity).toHaveLength(counts.length);
  });
  it('gives the published cell of a real gold sample', () => {
    // RRUFF R070279 states a = 4.0792(2) Å.
    const data = parseCSV(goldFile);
    const counts = data.map((d) => d.intensity);
    const gold = parseCIF("_cell_length_a 4.06\n_cell_length_b 4.06\n_cell_length_c 4.06\nloop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nAu 0 0 0\nAu 0 .5 .5\nAu .5 0 .5\nAu .5 .5 0\n");
    const r = refine({ angles: data.map((d) => d.angle), observed: counts, counts, structure: gold, wavelength: 1.5406, kAlpha2: true });
    expect(Math.abs(r.refinedStructure.a - 4.0792)).toBeLessThan(0.001);
  });
  it('says so when the structure is not the material', () => {
    expect(run(corundum).warnings.join(' ')).toMatch(/does not match|not the material|limit/);
  });
  it('warns when the file names a space group without its operations', () => {
    expect(run(siliconFile).warnings.join(' ')).toMatch(/does not list its symmetry operations/);
  });
  it('explains what it cannot do', () => {
    expect(() => run(anatase, { angles: x.slice(0, 10), observed: counts.slice(0, 10), counts: counts.slice(0, 10) })).toThrow(/at least 50/);
    expect(() => run(anatase, { observed: counts.map(() => 0) })).toThrow(/no intensity/);
  });
});
