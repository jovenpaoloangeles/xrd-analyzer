import React from 'react';
import Plot from 'react-plotly.js';
import { DataSet, ProcessingParams } from '../types';

import type { Theme } from '../brand/useTheme';
import { CHART, resolveColor } from '../chartTheme';
import { PeakMatch } from '../utils/peakMatching';
import { calculateWaterfallOffset } from '../utils/dataProcessing';

interface XRDChartPlotlyProps {
  datasets: DataSet[];
  peakMatches?: PeakMatch[];
  params: ProcessingParams;
  theme: Theme;
}

export const XRDChartPlotly: React.FC<XRDChartPlotlyProps> = ({ datasets, peakMatches, params, theme }) => {
  const chart = CHART[theme];
  // Prepare traces for each dataset
  // Use generic object typing for Plotly traces to avoid type errors
  // Create traces array for all datasets and their peaks
  const traces: Array<Partial<Record<string, any>>> = [];
  
  const mode = params.comparison.mode;
  const offsetValue = params.comparison.offset;

  // Process each dataset and immediately add its peaks
  datasets.forEach((dataset, index) => {
    // Use the dataset's original color
    const color = resolveColor(dataset.color, theme);
    if (!dataset.visible) return;
    
    // Calculate vertical offset for waterfall mode
    const currentOffset = calculateWaterfallOffset(index, offsetValue, mode);

    const x = dataset.data.map(d => d.angle);
    const y = dataset.data.map(d => (d.backgroundSubtracted ?? d.intensity) + currentOffset);
    
    // Create a unique group name for this dataset and its peaks
    const groupName = `dataset-${index}`;
    
    // Add the dataset line trace
    traces.push({
      x,
      y,
      type: 'scatter',
      mode: 'lines',
      name: dataset.name,
      legendgroup: groupName,
      line: { color, width: 1.5 },
    } as any);
    
    // Immediately add peaks trace if available (to keep them adjacent in the legend)
    if (dataset.peaks && dataset.peaks.length > 0) {
      traces.push({
        x: dataset.peaks.map(p => p.angle),
        y: dataset.peaks.map(p => p.intensity + currentOffset),
        mode: 'markers',
        type: 'scatter',
        name: 'Peaks',
        legendgroup: groupName,
        marker: {
          color,
          size: 8,
          symbol: 'circle',
          line: { color: 'black', width: 0 },
        },
        hoverinfo: 'text',
        text: dataset.peaks.map((p, i) => `Peak ${i + 1}: ${p.angle.toFixed(2)}°<br>Intensity: ${p.intensity.toFixed(0)}`),
      } as any);
    }
  });

  // Add Rietveld Refinement results
  if (params.rietveld.enabled && params.rietveld.result) {
    const sample = datasets.find(d => d.id === params.rietveld.resultFor && d.visible);
    if (sample) {
      const x = sample.data.map(d => d.angle);
      const obs = sample.data.map(d => d.backgroundSubtracted ?? d.intensity);
      const calc = params.rietveld.result.calculatedIntensity;
      const diff = obs.map((o, i) => o - calc[i]);
      
      // Calculate a negative offset for the difference plot so it doesn't overlap
      const diffOffset = -Math.max(...obs) * 0.15;
      const shiftedDiff = diff.map(d => d + diffOffset);

      // 1. Calculated Profile
      traces.push({
        x,
        y: calc,
        type: 'scatter',
        mode: 'lines',
        name: 'Calculated',
        line: { color: theme === 'dark' ? '#d4a445' : '#b8862b', width: 2, dash: 'solid' },
      } as any);

      // 2. Difference Plot
      traces.push({
        x,
        y: shiftedDiff,
        type: 'scatter',
        mode: 'lines',
        name: 'Measured minus calculated',
        line: { color: chart.muted, width: 1 },
      } as any);

      // 3. Difference zero-line
      traces.push({
        x: [x[0], x[x.length - 1]],
        y: [diffOffset, diffOffset],
        type: 'scatter',
        mode: 'lines',
        name: 'Diff Baseline',
        showlegend: false,
        line: { color: chart.grid, width: 1, dash: 'dash' },
      } as any);
    }
  }

  // Add matched peaks as markers (if any)
  if (peakMatches && peakMatches.length > 0) {
    // Note: Matched peaks logic might need adjustment if sample/ref have different offsets
    // For now, let's keep them at original intensity or adjust if needed.
    // Usually, matched peaks are shown on the sample.
    traces.push({
      x: peakMatches.map(m => m.samplePeak.angle),
      y: peakMatches.map(m => {
        // Find dataset index to apply same offset
        const dsIndex = datasets.findIndex(ds => ds.name === m.sampleDataset);
        const currentOffset = calculateWaterfallOffset(dsIndex, offsetValue, mode);
        return m.samplePeak.intensity + currentOffset;
      }),
      mode: 'markers',
      type: 'scatter',
      name: 'Matched peaks',
      marker: {
        color: chart.match,
        size: 8,
        symbol: 'star',
        line: { color: 'black', width: 0 },
      },
      hoverinfo: 'text',
      text: peakMatches.map(m => `Sample: ${m.sampleDataset}<br>Ref: ${m.referenceDataset}<br>Δ: ${m.delta.toFixed(3)}°`),
    } as any);
  }

  const axis = { gridcolor: chart.grid, linecolor: chart.muted, zeroline: false, tickfont: { color: chart.muted } };
  const layout = {
    xaxis: { ...axis, title: { text: '2θ (degrees)' }, showgrid: false, showline: true, ticks: 'outside' as const, tickcolor: chart.muted },
    yaxis: { ...axis, title: { text: 'Intensity (counts)' } },
    legend: { orientation: 'h' as const, x: 0, y: 1.02, yanchor: 'bottom' as const, traceorder: 'grouped' as const, itemsizing: 'constant' as const, tracegroupgap: 5 },
    autosize: true,
    margin: { t: 40, l: 72, r: 24, b: 56 },
    plot_bgcolor: chart.surface,
    paper_bgcolor: chart.surface,
    font: { family: "'Geist Variable', Geist, sans-serif", size: 13, color: chart.ink },
    hoverlabel: { bgcolor: chart.surface, bordercolor: chart.grid, font: { color: chart.ink } },
    modebar: { bgcolor: 'rgba(0,0,0,0)', color: chart.muted, activecolor: chart.ink },
  };

  return (
    <div className="h-[340px] w-full overflow-hidden rounded-lg border bg-card [text-shadow:none] sm:h-[420px] md:h-[500px]">
      {/* Type assertion to bypass TS error for plotly prop */}
      {(
        <Plot
          data={traces}
          layout={layout}
          useResizeHandler
          style={{ width: '100%', height: '100%' }}
          config={{
            responsive: true,
            displaylogo: false,
            toImageButtonOptions: {
              format: 'png',
              filename: 'xrd-pattern',
              height: 500,
              width: 900,
              scale: 2,
            },
          }}
        /> as any
      )}
    </div>
  );
};
