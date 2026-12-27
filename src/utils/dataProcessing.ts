import { XRDData, ProcessedData, Peak, ProcessingParams } from '../types';
import { smoothSignal } from './smoothing';
import { subtractBackground as subtractBG } from './backgroundSubtraction';
import { findPeaks as findPeaksUtil } from './peakDetection';

export const parseCSV = (text: string): XRDData[] => {
  const lines = text.trim().split(/\r?\n/); // Split by newline, handling \r\n

  const data: XRDData[] = [];
  lines.forEach((line, index) => {
    const trimmedLine = line.trim();
    // Skip empty lines or lines starting with #
    if (!trimmedLine || trimmedLine.startsWith('#')) {
      return;
    }

    // Split by comma or whitespace
    const parts = trimmedLine.split(/[,\s]+/);
    if (parts.length >= 2) {
      const angle = parseFloat(parts[0]);
      const intensity = parseFloat(parts[1]);

      // Check if parsing resulted in valid numbers
      if (!isNaN(angle) && !isNaN(intensity)) {
        data.push({ angle, intensity });
      } else {
        console.warn(`Skipping invalid data line ${index + 1}: ${line}`);
      }
    } else {
      console.warn(`Skipping malformed line ${index + 1}: ${line}`);
    }
  });

  if (data.length === 0) {
    throw new Error('No valid numeric data pairs (angle, intensity) found in the provided text.');
  }

  // Later steps count on rising angles.
  return data.sort((a, b) => a.angle - b.angle);
};

export const smoothData = (data: ProcessedData[], params: ProcessingParams): ProcessedData[] => {
  const intensities = data.map(d => d.intensity);
  const smoothed = smoothSignal(intensities, {
    enabled: params.smoothing.enabled,
    windowSize: params.smoothing.windowSize,
    polynomial: params.smoothing.polynomialOrder,
  });

  return data.map((point, i) => ({
    ...point,
    smoothed: smoothed[i],
  }));
};

export const subtractBackground = (data: ProcessedData[], params: ProcessingParams): ProcessedData[] => {
  if (!params.background.enabled) {
    return data.map(point => ({
      ...point,
      backgroundSubtracted: point.smoothed ?? point.intensity,
    }));
  }

  const { corrected } = subtractBG(data.map(d => d.angle), data.map(d => d.smoothed ?? d.intensity), params.background);
  return data.map((point, i) => ({ ...point, backgroundSubtracted: corrected[i] }));
};

export const findPeaks = (data: ProcessedData[], params: ProcessingParams): Peak[] => {
  return findPeaksUtil(data, params);
};

export const calculateWaterfallOffset = (
  index: number,
  offsetValue: number,
  mode: 'overlay' | 'waterfall'
): number => {
  return mode === 'waterfall' ? index * offsetValue : 0;
};
