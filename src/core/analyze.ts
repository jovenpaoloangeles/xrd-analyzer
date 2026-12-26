import { addSizes, crystallinity } from './microstructure';
import { fitPeaks } from './peaks';
import { estimateBackground, savitzkyGolay } from './signal';
import type { Analysis, Dataset, Params, Peak } from './types';

export const defaultParams: Params = {
  range: { min: null, max: null },
  smoothing: { enabled: false, window: 7, order: 2 },
  background: { enabled: true, method: 'snip', width: 4, order: 5 },
  peaks: { snr: 6, minHeight: 1, minDistance: 0.2, stripKa2: true },
  size: { shapeFactor: 0.9, instrumentFwhm: 0.05, caglioti: null, correction: 'mixed' },
  display: {
    axis: '2theta', scale: 'linear', normalize: 'none', mode: 'overlay', offset: 25,
    showBackground: false, showFit: true, showPeaks: true, showHkl: true,
  },
};

export type AnalysisInput = Pick<Dataset, 'x' | 'y' | 'radiation' | 'shift'>;

/** Everything derived from one pattern. Always starts from the raw data. */
export function analyze(input: AnalysisInput, params: Params): Analysis {
  const lo = params.range.min ?? -Infinity;
  const hi = params.range.max ?? Infinity;
  const x: number[] = [];
  const raw: number[] = [];
  input.x.forEach((v, i) => {
    const a = v - input.shift;
    if (a > 0 && a >= lo && a <= hi) {
      x.push(a);
      raw.push(input.y[i]);
    }
  });
  const smoothed = params.smoothing.enabled ? savitzkyGolay(raw, params.smoothing.window, params.smoothing.order) : raw;
  const { enabled, method, width, order } = params.background;
  const background = enabled ? estimateBackground(x, raw, method, width, order) : raw.map(() => 0);
  // Peaks are fitted to unsmoothed data: smoothing would broaden them and inflate R².
  const { peaks, curve } = fitPeaks(x, raw.map((v, i) => v - background[i]), raw, input.radiation, params.peaks);
  return {
    x,
    raw,
    smoothed,
    background,
    net: smoothed.map((v, i) => v - background[i]),
    peaks: addSizes(peaks, input.radiation.ka1, params.size),
    fit: curve,
    crystallinity: params.background.enabled ? crystallinity(x, raw, background) : null,
  };
}

export const isExcluded = (p: Peak, excluded: number[]) => excluded.some((a) => Math.abs(a - p.angle) < 0.05);
export const activePeaks = (peaks: Peak[], excluded: number[]) => peaks.filter((p) => !isExcluded(p, excluded));
