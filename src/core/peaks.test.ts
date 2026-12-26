import { analyze, activePeaks, defaultParams } from './analyze';
import { addSizes, calibrateInstrument, crystallinity, williamsonHall } from './microstructure';
import { RADIATIONS, dFromAngle, kBetaGhosts } from './radiation';
import { doublet, gaussianNoise, grid, peakAt } from './testing';

const Cu = RADIATIONS[0];
const x = grid(20, 100, 0.02);
const lines = [[31, 1500, 0.12, 0.3], [31.4, 700, 0.15, 0.5], [45, 3000, 0.4, 0.8], [60, 800, 1, 0.5], [75, 300, 0.25, 0.2]];
const g = gaussianNoise(1);
const y = x.map((v) => {
  const s = 200 + 300 * Math.exp(-(v - 20) / 25) + lines.reduce((t, [c, h, w, e]) => t + doublet(v, c, h, w, e, Cu), 0);
  return Math.max(0, s + Math.sqrt(s) * g());
});

describe('peak fitting', () => {
  const a = analyze({ x, y, radiation: Cu, shift: 0 }, defaultParams);
  it('finds exactly the peaks that are there', () => expect(a.peaks).toHaveLength(lines.length));
  it.each(lines.map((l, i) => [i, ...l]))('recovers peak %i at %f°', (i, center, height, fwhm) => {
    const p = a.peaks[i];
    expect(p.fitted).toBe(true);
    expect(Math.abs(p.angle - center)).toBeLessThan(0.015);
    expect(Math.abs(p.height / height - 1)).toBeLessThan(0.06);
    expect(Math.abs(p.fwhm / fwhm - 1)).toBeLessThan(0.08);
    expect(p.d).toBeCloseTo(dFromAngle(p.angle, Cu.ka1), 8);
  });
  it('reports errors that cover the deviation', () => {
    a.peaks.forEach((p, i) => expect(Math.abs(p.fwhm - lines[i][2])).toBeLessThan(4 * p.fwhmError!));
  });
  it('reports areas that follow width and height', () => expect(a.peaks[2].area / a.peaks[0].area).toBeGreaterThan(6));
  it('applies the 2θ offset and range limits', () => {
    const b = analyze({ x, y, radiation: Cu, shift: 0.5 }, { ...defaultParams, range: { min: 40, max: 50 } });
    expect(b.x[0]).toBeGreaterThanOrEqual(40);
    expect(b.peaks).toHaveLength(1);
    expect(b.peaks[0].angle).toBeCloseTo(44.5, 1);
  });
  it('does not let smoothing change fitted widths', () => {
    const b = analyze({ x, y, radiation: Cu, shift: 0 }, { ...defaultParams, smoothing: { enabled: true, window: 41, order: 2 } });
    expect(b.peaks[0].fwhm).toBe(a.peaks[0].fwhm);
  });
});

it.each([21, 22, 23, 24, 25])('finds no peaks in pure noise (seed %i)', (seed) => {
  const n = gaussianNoise(seed);
  expect(analyze({ x, y: x.map(() => 400 + 20 * n()), radiation: Cu, shift: 0 }, defaultParams).peaks).toHaveLength(0);
});
it('falls back to the half-maximum width when points are too few', () => {
  const p = analyze({ x: [10, 11, 12, 13, 14], y: [10, 10, 100, 10, 10], radiation: Cu, shift: 0 }, { ...defaultParams, background: { ...defaultParams.background, enabled: false } }).peaks;
  expect(p).toHaveLength(1);
  expect(p[0]).toMatchObject({ angle: 12, fitted: false });
});
it('survives empty and flat input', () => {
  expect(analyze({ x: [], y: [], radiation: Cu, shift: 0 }, defaultParams).peaks).toEqual([]);
  expect(analyze({ x, y: x.map(() => 0), radiation: Cu, shift: 0 }, defaultParams).peaks).toEqual([]);
});
it('excludes chosen peaks', () => expect(activePeaks([peakAt(30), peakAt(40)], [30.01]).map((p) => p.angle)).toEqual([40]));
it('recognises Kβ copies of strong lines', () => {
  expect([...kBetaGhosts([peakAt(34.47, 2), peakAt(38.29, 330), peakAt(44.5, 200)], Cu)]).toEqual([34.47]);
});

describe('size and strain', () => {
  const size = { ...defaultParams.size, instrumentFwhm: 0 };
  it('gives nanometres from ångström wavelengths', () => {
    // 0.9 × 0.1540593 nm / (1° in rad × cos 19.1°)
    expect(addSizes([peakAt(38.2, 1, { fwhm: 1 })], Cu.ka1, size)[0].size).toBeCloseTo(8.41, 1);
  });
  it('gives no size for a peak as narrow as the instrument', () => {
    expect(addSizes([peakAt(38, 1, { fwhm: 0.1 })], Cu.ka1, { ...size, instrumentFwhm: 0.1 })[0].size).toBeUndefined();
  });
  it('separates size from strain', () => {
    const RAD = Math.PI / 180;
    const peaks = [30, 45, 60, 80, 100].map((a) => {
      const t = (a / 2) * RAD;
      return peakAt(a, 100, { fwhm: ((0.9 * Cu.ka1) / 250 / Math.cos(t) + 4 * 0.002 * Math.tan(t)) / RAD, fwhmError: 0.001 });
    });
    const wh = williamsonHall(peaks, Cu.ka1, size)!;
    expect(wh.size).toBeCloseTo(25, 3);
    expect(wh.strain).toBeCloseTo(0.002, 6);
    expect(williamsonHall(peaks.slice(0, 2), Cu.ka1, size)).toBeNull();
  });
  it('calibrates the instrument from a standard', () => {
    const peaks = [20, 40, 60, 90, 120].map((a) => {
      const t = Math.tan((a * Math.PI) / 360);
      return peakAt(a, 1, { fwhm: Math.sqrt(0.004 * t * t - 0.002 * t + 0.005) });
    });
    const c = calibrateInstrument(peaks)!;
    expect(c.u).toBeCloseTo(0.004, 6);
    expect(c.v).toBeCloseTo(-0.002, 6);
    expect(c.w).toBeCloseTo(0.005, 6);
    expect(calibrateInstrument(peaks.slice(0, 3))).toBeNull();
  });
  it('estimates crystallinity from known areas', () => {
    const t = grid(10, 60, 0.05);
    const hump = t.map((v) => 100 * Math.exp(-(((v - 35) / 6) ** 2)));
    const net = t.map((v) => 1000 * Math.exp(-(((v - 30) / 0.6) ** 2)));
    expect(crystallinity(t, net.map((v, i) => v + hump[i]), hump)).toBeCloseTo(50, 0);
  });
});
