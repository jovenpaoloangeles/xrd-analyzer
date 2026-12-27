import type { Peak, ProcessedData, ProcessingParams } from '../types';
import { COMPANION, kAlpha2Distance } from './kAlpha';
import { type Fit, type FittedPeak, findPeaks as searchPeaks, fitPeaks, guessPeak, nearestIndex } from './peakFit';
import { arplsBaseline } from './signal';

const RAD = Math.PI / 180;
/** A peak has to stand this many times above the noise. */
const MIN_SNR = 6;
/** The curve under the peaks may bend over this many degrees. */
const BASELINE_WIDTH = 20;
const MIN_POINTS = 40;

/**
 * Scherrer: size = K·λ / (β·cos θ), with K = 0.9 and β the width that the sample
 * itself adds, in radians. λ is in Å and the size in nm. The instrument's width is
 * taken off with an exponent between 2, for Gaussian peaks, and 1, for Lorentzian.
 * Undefined when the peak is no wider than the instrument makes any peak.
 */
export function crystalliteSize(twoTheta: number, fwhm: number, eta: number, wavelength: number, instrument: number): number | undefined {
  const power = 1 + (1 - eta) ** 2;
  const own = fwhm ** power - Math.max(0, instrument) ** power;
  // Below a tenth of the width, what is left is noise.
  if (!(own > (0.1 * fwhm) ** power)) return undefined;
  const beta = own ** (1 / power) * RAD;
  return (0.9 * wavelength) / 10 / (beta * Math.cos((twoTheta / 2) * RAD));
}

interface Found {
  fit: Fit;
  prominence: Map<number, number>;
}

/**
 * Fits all peaks of the measured pattern at once, over a smooth baseline. Always on
 * the data as measured: smoothing widens peaks and would make crystals look smaller.
 */
function fitPattern(x: number[], y: number[], kAlpha2: boolean): Found {
  const step = (x[x.length - 1] - x[0]) / (x.length - 1);
  const cutoff = Math.min(BASELINE_WIDTH, x[x.length - 1] - x[0]) / step;
  const companion = kAlpha2 ? COMPANION : undefined;
  const above = (curve: number[]) => {
    const base = arplsBaseline(y.map((v, i) => v - curve[i]), cutoff);
    return y.map((v, i) => v - base[i]);
  };
  let corrected = above(y.map(() => 0));
  let seeds = searchPeaks(x, corrected, MIN_SNR);
  if (companion) {
    // At high angles Kα2 shows as a peak of its own. It belongs to the taller one before it.
    seeds = seeds.filter((s) => !seeds.some((main) => main !== s && main.prominence > s.prominence && Math.abs(main.center + kAlpha2Distance(main.center) - s.center) < Math.max(2 * step, 0.25 * kAlpha2Distance(main.center))));
  }
  let fit = fitPeaks(x, corrected, seeds.map((s) => guessPeak(x, corrected, s.center, 'voigt')), 'voigt', 1e-4, companion);
  // Find the baseline again without the peaks, so that it does not eat into their tails.
  for (let pass = 0; pass < 3 && fit.peaks.length > 0; pass++) {
    corrected = above(fit.curve);
    fit = fitPeaks(x, corrected, fit.peaks, 'voigt', pass === 2 ? 1e-8 : 1e-4, companion);
  }
  return { fit, prominence: new Map(seeds.map((s) => [s.center, s.prominence])) };
}

/** The last few fits. Settings that do not touch the measured data must not cost a new one. */
const recent: { x: number[]; y: number[]; kAlpha2: boolean; found: Found }[] = [];
const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function fitted(x: number[], y: number[], kAlpha2: boolean): Found {
  const known = recent.find((r) => r.kAlpha2 === kAlpha2 && same(r.y, y) && same(r.x, x));
  if (known) return known.found;
  const found = fitPattern(x, y, kAlpha2);
  recent.unshift({ x, y, kAlpha2, found });
  recent.length = Math.min(recent.length, 12);
  return found;
}

/** Local maxima, for patterns with too few points to fit. Their widths stay unknown. */
function highPoints(x: number[], shown: number[]): { center: number; prominence: number }[] {
  const out: { center: number; prominence: number }[] = [];
  for (let i = 1; i < x.length - 1; i++) {
    if (!(shown[i] > shown[i - 1] && shown[i] > shown[i + 1])) continue;
    let left = shown[i];
    for (let k = i - 1; k >= 0 && shown[k] <= shown[i]; k--) left = Math.min(left, shown[k]);
    let right = shown[i];
    for (let k = i + 1; k < x.length && shown[k] <= shown[i]; k++) right = Math.min(right, shown[k]);
    out.push({ center: x[i], prominence: shown[i] - Math.max(left, right) });
  }
  return out;
}

export const findPeaks = (data: ProcessedData[], params: ProcessingParams): Peak[] => {
  if (data.length < 3) return [];
  const ordered = [...data].sort((a, b) => a.angle - b.angle);
  const x = ordered.map((d) => d.angle);
  // What the chart draws, for the heights and the markers.
  const shown = ordered.map((d) => d.backgroundSubtracted ?? d.intensity);
  const { minHeight, minDistance, minProminence, useMinHeight, useMinDistance, useMinProminence, wavelength, instrumentBroadening, kAlpha2 } = params.peaks;

  let found: (Peak & { prominence: number })[];
  if (data.length < MIN_POINTS) {
    found = highPoints(x, shown).map((p) => ({ angle: p.center, intensity: shown[nearestIndex(x, p.center)], prominence: p.prominence }));
  } else {
    const { fit, prominence } = fitted(x, ordered.map((d) => d.intensity), Boolean(kAlpha2));
    found = fit.peaks
      .filter((p) => p.height > 0)
      .map((p: FittedPeak) => {
        const base = { angle: p.center, intensity: shown[nearestIndex(x, p.center)], prominence: prominence.get(p.seed) ?? p.height };
        if (p.doubtful) return base;
        return {
          ...base,
          angleError: p.errors.center,
          width: p.fwhm,
          widthError: p.errors.fwhm,
          area: p.area,
          crystalliteSize: crystalliteSize(p.center, p.fwhm, p.eta, wavelength, instrumentBroadening),
          fit: { type: 'pseudoVoigt' as const, params: { amplitude: p.height, center: p.center, width: p.fwhm, mixing: p.eta } },
        };
      });
  }

  const highest = Math.max(...shown);
  let kept = found.filter((p) => (!useMinHeight || p.intensity > (highest || 1) * minHeight) && (!useMinProminence || p.prominence >= minProminence));
  if (useMinDistance) {
    // The taller peak of a close pair stays.
    kept = [...kept].sort((a, b) => b.intensity - a.intensity).reduce<typeof kept>((list, p) => (list.some((q) => Math.abs(q.angle - p.angle) < minDistance) ? list : [...list, p]), []);
  }
  return kept.sort((a, b) => a.angle - b.angle).map(({ prominence: _prominence, ...peak }) => peak);
};
