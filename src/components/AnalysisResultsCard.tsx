import React, { useState } from 'react';
import { CardHeader, CardTitle, CardContent } from './ui/card';
import { DataSet, Peak } from '../types';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from './ui/dropdown-menu';
import { ChevronDown, MoreVertical } from 'lucide-react';

interface AnalysisResultsCardProps {
  dataset: DataSet;
}

function getMainPeak(peaks: Peak[]): Peak | undefined {
  if (!peaks.length) return undefined;
  return peaks.reduce((max, p) => p.intensity > max.intensity ? p : max, peaks[0]);
}

function average(values: (number | undefined)[], digits: number): string {
  const known = values.filter((v): v is number => v !== undefined);
  return known.length ? (known.reduce((a, b) => a + b, 0) / known.length).toFixed(digits) : '–';
}

/** Beyond this the peak is so close to the instrument's own width that the number means little. */
const LARGEST = 200;

function sizeText(size: number | undefined): string {
  if (size === undefined) return '–';
  return size > LARGEST ? `over ${LARGEST}` : size.toFixed(1);
}

/** 0.213 ± 0.004, or a dash when it could not be measured. */
function withError(value: number | undefined, error: number | undefined, digits: number): string {
  if (value === undefined) return '–';
  return error !== undefined && Number.isFinite(error) ? `${value.toFixed(digits)} ± ${Math.max(error, 10 ** -digits).toFixed(digits)}` : value.toFixed(digits);
}

function exportPeaksAsJSON(dataset: DataSet) {
  const blob = new Blob([JSON.stringify(dataset.peaks, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${dataset.name}-peaks.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportPeaksAsTXT(dataset: DataSet) {
  let txt = 'Peak\tAngle (2θ)\tIntensity\tFWHM\tCrystallite Size (nm)\n';
  txt += dataset.peaks.map((p, idx) =>
    `${idx + 1}\t${p.angle.toFixed(2)}\t${p.intensity.toFixed(0)}\t${p.width?.toFixed(3) ?? ''}\t${p.crystalliteSize === undefined ? '' : sizeText(p.crystalliteSize)}`
  ).join('\n');
  const blob = new Blob([txt], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${dataset.name}-peaks.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function copyPeaksToClipboard(dataset: DataSet) {
  let txt = 'Peak\tAngle (2θ)\tIntensity\tFWHM\tCrystallite Size (nm)\n';
  txt += dataset.peaks.map((p, idx) =>
    `${idx + 1}\t${p.angle.toFixed(2)}\t${p.intensity.toFixed(0)}\t${p.width?.toFixed(3) ?? ''}\t${p.crystalliteSize === undefined ? '' : sizeText(p.crystalliteSize)}`
  ).join('\n');
  if (navigator.clipboard) {
    navigator.clipboard.writeText(txt);
  } else {
    // fallback for older browsers
    const textarea = document.createElement('textarea');
    textarea.value = txt;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }
}

export const AnalysisResultsCard: React.FC<AnalysisResultsCardProps> = ({ dataset }) => {
  const [open, setOpen] = useState(false);
  const { peaks } = dataset;

  return (
    <div className="border-t [h2+&]:border-t-0">
      <CardHeader className="flex flex-row items-center justify-between px-0 py-4">
        <div>
          <CardTitle className="font-display text-xl font-medium tracking-tight">
            <button type="button" className="flex items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(o => !o)}>
              {dataset.name}
              <ChevronDown size={18} className={open ? 'rotate-180' : undefined} aria-hidden="true" />
            </button>
          </CardTitle>
          <div className="mt-2 text-sm text-muted-foreground">
            {peaks.length} {peaks.length === 1 ? 'peak' : 'peaks'}, average width (FWHM) {average(peaks.map(p => p.width), 3)}°
          </div>
          <div className="mt-1 flex flex-wrap gap-x-5 text-sm">
            <span>{(() => {
              const mainPeak = getMainPeak(peaks);
              return mainPeak ? `Tallest at ${mainPeak.angle.toFixed(2)}° (${mainPeak.intensity.toFixed(0)} counts)` : 'No tallest peak';
            })()}</span>
            <span>Average crystallite {average(peaks.map(p => (p.crystalliteSize !== undefined && p.crystalliteSize <= LARGEST ? p.crystalliteSize : undefined)), 1)} nm</span>
          </div>
        </div>
        <div className="flex flex-col gap-1 items-end">
          <DropdownMenu>
            <DropdownMenuTrigger className="grid h-9 w-9 place-items-center rounded-md hover:bg-accent" aria-label={`Save the peaks of ${dataset.name}`}>
              <MoreVertical className="w-5 h-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => { exportPeaksAsJSON(dataset); }}>Save as JSON</DropdownMenuItem>
              <DropdownMenuItem onClick={() => { exportPeaksAsTXT(dataset); }}>Save as text</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => { copyPeaksToClipboard(dataset); }}>Copy to clipboard</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </CardHeader>
      {open && (
        <CardContent className="px-0 pb-4 pt-0">
          {peaks.length === 0 ? (
            <div className="text-sm text-muted-foreground">No peaks detected.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-80 text-[15px] tabular-nums">
                <thead>
                  <tr>
                    <th className="border-b py-2 pr-4 text-left text-sm font-normal text-muted-foreground">#</th>
                    <th className="border-b py-2 pr-4 text-left text-sm font-normal text-muted-foreground">Angle, 2θ (°)</th>
                    <th className="border-b py-2 pr-4 text-left text-sm font-normal text-muted-foreground">Intensity</th>
                    <th className="border-b py-2 pr-4 text-left text-sm font-normal text-muted-foreground">Width, FWHM (°)</th>
                    <th className="border-b py-2 pr-4 text-left text-sm font-normal text-muted-foreground">Crystallite (nm)</th>
                  </tr>
                </thead>
                <tbody>
                  {peaks.map((peak, idx) => (
                    <tr key={idx}>
                      <td className="border-b py-2 pr-4">{idx + 1}</td>
                      <td className="border-b py-2 pr-4">{withError(peak.angle, peak.angleError, 3)}</td>
                      <td className="border-b py-2 pr-4">{peak.intensity.toFixed(0)}</td>
                      <td className="border-b py-2 pr-4">{withError(peak.width, peak.widthError, 3)}</td>
                      <td className="border-b py-2 pr-4">{sizeText(peak.crystalliteSize)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 max-w-[72ch] text-sm text-muted-foreground">
                Widths come from fitting every peak of the measured pattern. The ± is one standard error from that fit. A dash means that the width could not be measured, or that the peak is no wider than your instrument makes any peak, so the crystals are too large for this method.
              </p>
            </div>
          )}
        </CardContent>
      )}
    </div>
  );
};
