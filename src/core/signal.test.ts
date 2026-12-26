import { cubic, estimateBackground, noiseLevel, savitzkyGolay, validWindow } from './signal';
import { doublet, gaussianNoise, grid } from './testing';
import { RADIATIONS } from './radiation';
import type { BackgroundMethod } from './types';

describe('savitzkyGolay', () => {
  it('leaves polynomials up to its order unchanged, edges included', () => {
    const y = grid(0, 20, 1).map((x) => 3 + 2 * x - 0.5 * x * x);
    savitzkyGolay(y, 7, 2).forEach((v, i) => expect(v).toBeCloseTo(y[i], 6));
  });
  it('keeps the level of a constant signal instead of returning its derivative', () => {
    expect(savitzkyGolay(Array(9).fill(100), 5, 2).every((v) => Math.abs(v - 100) < 1e-6)).toBe(true);
  });
  it('reduces noise', () => {
    const g = gaussianNoise(3);
    const y = Array.from({ length: 500 }, () => 100 + 10 * g());
    expect(noiseLevel(savitzkyGolay(y, 15, 2))).toBeLessThan(noiseLevel(y) / 3);
  });
  it('repairs unusable windows', () => {
    expect(validWindow(NaN, 2, 100)).toBe(5);
    expect(validWindow(6, 2, 100)).toBe(7);
    expect(validWindow(99, 2, 10)).toBe(9);
    expect(savitzkyGolay([1, 2], 5, 2)).toEqual([1, 2]);
  });
});

it('estimates the noise level under strong peaks', () => {
  const g = gaussianNoise(5);
  const y = grid(20, 60, 0.02).map((x) => 1000 + doublet(x, 40, 50000, 0.2, 0.5, RADIATIONS[0]) + 30 * g());
  expect(noiseLevel(y)).toBeGreaterThan(26);
  expect(noiseLevel(y)).toBeLessThan(34);
});

describe('estimateBackground', () => {
  const x = grid(15, 95, 0.02);
  const truth = x.map((v) => 600 * Math.exp(-(v - 15) / 25) + 200);
  const g = gaussianNoise(9);
  const y = x.map((v, i) => {
    const s = truth[i] + doublet(v, 31, 3000, 0.15, 0.4, RADIATIONS[0]) + doublet(v, 62, 1500, 0.6, 0.6, RADIATIONS[0]);
    return s + Math.sqrt(s) * g();
  });
  it.each<BackgroundMethod>(['snip', 'rolling', 'sliding', 'spline', 'polynomial'])('%s follows a decaying background under peaks', (method) => {
    const b = estimateBackground(x, y, method, 5, 6);
    const rms = Math.sqrt(b.reduce((s, v, i) => s + (v - truth[i]) ** 2, 0) / b.length);
    expect(rms).toBeLessThan(45); // against peaks of 3000 and a background falling from 800 to 220
    const at62 = x.findIndex((v) => v >= 62);
    expect(b[at62]).toBeLessThan(truth[at62] + 150);
  });
  it('copes with very short patterns', () => expect(estimateBackground([1, 2], [3, 4], 'snip', 3)).toEqual([0, 0]));
});

it('interpolates without overshoot', () => {
  const v = cubic([0, 1, 2, 3], [0, 0, 10, 10], grid(0, 3, 0.1));
  expect(Math.min(...v)).toBeGreaterThanOrEqual(-1e-9);
  expect(Math.max(...v)).toBeLessThanOrEqual(10 + 1e-9);
});
