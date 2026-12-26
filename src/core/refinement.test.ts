import gold from '../../public/samples/Gold.txt?raw';
import { analyze, defaultParams } from './analyze';
import { cellMass, cellVolume, expandAtoms, lorentzPolarization, powderLines } from './crystal';
import { phaseLibrary } from './library';
import { hklLabel, matchLines, mergeLines, refineCell, searchPhases } from './matching';
import { parseText } from './parsers';
import { pseudoVoigtArea } from './profile';
import { RADIATIONS } from './radiation';
import { defaultRietveldOptions, refine } from './rietveld';
import { doublet, gaussianNoise, grid, peakAt } from './testing';
import type { Structure } from './types';

const Cu = RADIATIONS[0];
const phase = (name: string) => phaseLibrary().find((p) => p.name === name)!;
const pattern = parseText(gold, 'Gold');
const analysis = analyze({ ...pattern, radiation: Cu, shift: 0 }, defaultParams);

describe('measured gold pattern (RRUFF R070279, a = 4.0792(2) Å)', () => {
  it('shows the five gold lines, not thousands of noise peaks', () => {
    expect(analysis.peaks.map((p) => Math.round(p.angle))).toEqual([38, 44, 65, 78, 82]);
  });
  it('adds only the weak Kβ line at higher sensitivity', () => {
    const a = analyze({ ...pattern, radiation: Cu, shift: 0 }, { ...defaultParams, peaks: { ...defaultParams.peaks, snr: 4 } });
    expect(a.peaks.map((p) => Math.round(p.angle))).toEqual([34, 38, 44, 65, 78, 82]);
  });
  it('is identified as gold', () => expect(searchPhases(analysis.peaks, phaseLibrary(), Cu, [5, 90])[0].structure.name).toBe('Gold'));
  it('gives the published cell from peak positions', () => {
    const f = refineCell(phase('Gold'), analysis.peaks, Cu, [5, 90]);
    expect(Math.abs(f.cell.a - 4.0792)).toBeLessThan(0.002);
    expect(f.rms).toBeLessThan(0.02);
  });
  it('gives the published cell from a Rietveld fit', () => {
    const r = refine({ ...pattern, structures: [phase('Gold')], radiation: Cu, options: defaultRietveldOptions });
    expect(Math.abs(r.phases[0].cell.a - 4.0792)).toBeLessThan(0.002);
    expect(r.converged).toBe(true);
    expect(r.warnings[0]).toMatch(/raw counts/);
  });
});

/** Mixture computed directly from structure factors, without the refinement code. */
function mixture(parts: [string, number, number][], x: number[], seed: number) {
  const y = x.map((v) => 150 + 200 * Math.exp(-(v - 15) / 20));
  for (const [name, weight, stretch] of parts) {
    const base = phase(name);
    const s: Structure = { ...base, cell: { ...base.cell, a: base.cell.a * stretch, b: base.cell.b * stretch, c: base.cell.c * stretch } };
    const zmv = cellMass(expandAtoms(s)) * cellVolume(s.cell);
    for (const l of powderLines(s, Cu, 14, 90)) {
      const area = (8 * weight * l.f2 * l.multiplicity * lorentzPolarization(l.angle)) / zmv;
      const fwhm = 0.08 + 0.06 / Math.cos((l.angle * Math.PI) / 360);
      x.forEach((v, i) => {
        if (Math.abs(v - l.angle) < 5) y[i] += doublet(v, l.angle, area / 1.5 / (fwhm * pseudoVoigtArea(0.5)), fwhm, 0.5, Cu);
      });
    }
  }
  const g = gaussianNoise(seed);
  return y.map((v) => Math.max(0, Math.round(v + Math.sqrt(v) * g())));
}

describe('Rietveld refinement of a known mixture', () => {
  const parts: [string, number, number][] = [['Corundum', 50, 1.001], ['Zincite', 30, 0.999], ['Rutile', 20, 1.0005]];
  const x = grid(15, 85, 0.02);
  const y = mixture(parts, x, 7);
  const stages = new Set<string>();
  const r = refine({ x, y, structures: parts.map((p) => phase(p[0])), radiation: Cu, options: defaultRietveldOptions }, (s) => stages.add(s));
  it('fits to the noise', () => {
    expect(r.gof).toBeLessThan(1.15);
    expect(r.gof).toBeGreaterThan(0.9);
    expect(stages.has('Final cycles')).toBe(true);
  });
  it.each(parts.map((p, i) => [p[0], i, p[1], p[2]] as const))('recovers the weight and cell of %s', (name, i, weight, stretch) => {
    expect(Math.abs(r.phases[i].weight - weight)).toBeLessThan(0.7);
    expect(r.phases[i].cell.a / phase(name).cell.a).toBeCloseTo(stretch, 4);
  });
  it('reports a phase that is not there', () => {
    const q = refine({ x, y: mixture([['Corundum', 50, 1]], x, 3), structures: [phase('Corundum'), phase('Halite')], radiation: Cu, options: defaultRietveldOptions });
    expect(q.phases[1].weight).toBeLessThan(0.5);
  });
});

it('recovers texture', () => {
  const s = phase('Gold');
  const x = grid(25, 100, 0.03);
  const r0 = 0.6;
  const y = x.map(() => 100);
  for (const l of powderLines(s, Cu, 20, 100)) {
    let w = 0;
    for (const a of [1, -1]) for (const b of [1, -1]) {
      const c2 = (l.h * a + l.k * b + l.l) ** 2 / 3 / (l.h ** 2 + l.k ** 2 + l.l ** 2);
      w += (r0 * r0 * c2 + (1 - c2) / r0) ** -1.5 / 4;
    }
    x.forEach((v, i) => (y[i] += doublet(v, l.angle, l.relative * 30 * w, 0.25, 0.4, Cu)));
  }
  const r = refine({ x, y, structures: [s], radiation: Cu, options: { ...defaultRietveldOptions, texture: [[1, 1, 1]] } });
  expect(r.phases[0].texture).toBeCloseTo(r0, 1);
});

it('refuses impossible refinements with a reason', () => {
  const o = { radiation: Cu, options: defaultRietveldOptions };
  expect(() => refine({ x: grid(10, 90, 0.1), y: grid(10, 90, 0.1), structures: [], ...o })).toThrow(/phase/);
  expect(() => refine({ x: [1], y: [1], structures: [phase('Gold')], ...o })).toThrow(/points/);
  expect(() => refine({ x: grid(10, 90, 0.1), y: grid(10, 90, 0.1).map(() => 0), structures: [phase('Gold')], ...o })).toThrow(/positive/);
  expect(() => refineCell(phase('Gold'), [peakAt(38.2)], Cu, [5, 90])).toThrow(/needed/);
});

describe('matching', () => {
  it('merges unresolved lines and labels them', () => {
    expect(mergeLines([{ angle: 30, relative: 50 }, { angle: 30.02, relative: 50 }, { angle: 40, relative: 50 }]).map((l) => l.relative)).toEqual([100, 50]);
    expect(hklLabel({ h: 1, k: -1, l: 10 })).toBe('1 1\u0305 10');
  });
  it('scores a perfect match near 100 and an unrelated one near 0', () => {
    const lines = [30, 40, 55].map((angle) => ({ angle, relative: 100 }));
    expect(matchLines([30, 40, 55].map((a) => peakAt(a)), lines, [10, 80])!.score).toBeCloseTo(100, 0);
    expect(matchLines([33, 47, 61].map((a) => peakAt(a)), lines, [10, 80])!.score).toBe(0);
    expect(matchLines([], lines, [10, 80])).toBeNull();
  });
});
