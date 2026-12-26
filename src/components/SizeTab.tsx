import { useMemo } from 'react';
import type { Dispatch } from 'react';
import { Button } from './ui/button';
import { Plot } from './Plot';
import { Empty, Notice, NumberField, Section, SelectField, Stat } from './controls';
import { activePeaks } from '../core/analyze';
import { calibrateInstrument, williamsonHall } from '../core/microstructure';
import type { Analysis, Dataset, Params } from '../core/types';
import { resolveColor } from '../app/colors';
import { withError } from '../app/format';
import { baseLayout } from '../app/figure';
import type { Action } from '../app/state';

export function SizeTab({ dataset, analysis, size, dispatch, dark, notify }: {
  dataset: Dataset; analysis: Analysis; size: Params['size']; dispatch: Dispatch<Action>; dark: boolean; notify: (text: string, tone?: 'error') => void;
}) {
  const set = (change: Partial<Params['size']>) => dispatch({ type: 'params', section: 'size', change });
  const peaks = useMemo(() => activePeaks(analysis.peaks, dataset.excluded), [analysis, dataset.excluded]);
  const wh = useMemo(() => williamsonHall(peaks, dataset.radiation.ka1, size), [peaks, dataset.radiation, size]);
  const sized = peaks.filter((p) => p.size && p.fitted);
  const main = sized.reduce<(typeof sized)[number] | null>((m, p) => (!m || p.height > m.height ? p : m), null);
  const narrow = peaks.filter((p) => p.fitted && !p.size).length;

  const figure = useMemo(() => {
    if (!wh) return null;
    const base = baseLayout(dark);
    const top = Math.max(...wh.points.map((p) => p.x)) * 1.08;
    const grid = dark ? '#383838' : '#e7e7e7';
    return {
      data: [
        { x: [0, top], y: [wh.intercept * 1e3, (wh.intercept + wh.slope * top) * 1e3], mode: 'lines', type: 'scatter', line: { color: dark ? '#fafafa' : '#1f1f1f', width: 1.5, dash: 'dash' }, hoverinfo: 'skip' },
        { x: wh.points.map((p) => p.x), y: wh.points.map((p) => p.y * 1e3), mode: 'markers', type: 'scatter', marker: { size: 9, color: resolveColor(dataset.color, dark) }, text: wh.points.map((p) => `${p.angle.toFixed(2)}°`), hovertemplate: 'Peak at %{text}<br>4 sin θ = %{x:.3f}<br>β cos θ = %{y:.3f} × 10⁻³<extra></extra>' },
      ],
      layout: {
        ...base, showlegend: false,
        xaxis: { title: { text: '4 sin θ' }, range: [0, top], gridcolor: grid, zeroline: false },
        yaxis: { title: { text: 'β cos θ (10⁻³ rad)' }, rangemode: 'tozero', gridcolor: grid, zeroline: false, automargin: true },
      },
    };
  }, [wh, dark, dataset.color]);

  const calibrate = () => {
    const c = calibrateInstrument(peaks);
    if (c) {
      set({ caglioti: c });
      notify(`Instrument profile taken from ${dataset.name}.`);
    } else notify('Calibration needs at least four fitted peaks from a line-profile standard, spread over the pattern.', 'error');
  };

  if (!peaks.length) return <Empty title="No peaks to analyse">Detect some peaks first.</Empty>;
  return (
    <div className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-3">
        <Stat label="Scherrer size" value={main ? `${withError(main.size, main.sizeError, 1)} nm` : '–'} note={main ? `strongest peak, ${main.angle.toFixed(2)}°` : 'no peak is broader than the instrument'} />
        <Stat label="Williamson–Hall size" value={wh?.size ? `${withError(wh.size, wh.sizeError, 1)} nm` : '–'} note={!wh ? 'needs three usable peaks' : wh.size ? undefined : 'intercept is zero within its error'} />
        <Stat label="Microstrain" value={wh ? `${withError(wh.strain * 1e3, wh.strainError * 1e3, 2)} × 10⁻³` : '–'} note={wh ? `R² = ${wh.r2.toFixed(2)}, ${wh.points.length} peaks` : undefined} />
      </div>
      {!size.caglioti && <Notice tone="warning">These values assume an instrument width of {size.instrumentFwhm}°, which has not been measured. Calibrate below for reliable sizes.</Notice>}
      {narrow > 0 && <Notice tone="warning">{narrow} peak{narrow > 1 ? 's are' : ' is'} not measurably broader than the instrument and {narrow > 1 ? 'give' : 'gives'} no size.</Notice>}
      {figure && (
        <Section title="Williamson–Hall plot">
          <Plot figure={figure} className="h-72" label="Williamson–Hall plot" />
          {wh && wh.r2 < 0.7 && <Notice tone="warning">The points do not follow a line well (R² = {wh.r2.toFixed(2)}). Broadening probably differs between crystal directions, or the peaks come from more than one phase. Untick foreign peaks in the Peaks tab.</Notice>}
        </Section>
      )}
      <Section title="Instrument">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {!size.caglioti && <NumberField label="Instrument FWHM (°)" value={size.instrumentFwhm} min={0} max={2} step={0.01} onChange={(v) => set({ instrumentFwhm: v! })} hint="Width your diffractometer gives a perfect crystal. The default is only a typical value, and sizes depend on it." />}
          <SelectField label="Width correction" value={size.correction} onChange={(correction) => set({ correction })} options={[['mixed', 'Mixed: B − b²/B'], ['gaussian', 'Gaussian: √(B² − b²)'], ['lorentzian', 'Lorentzian: B − b']]} />
          <NumberField label="Shape factor K" value={size.shapeFactor} min={0.5} max={1.5} step={0.01} onChange={(v) => set({ shapeFactor: v! })} />
        </div>
        {size.caglioti ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>Calibrated: FWHM² = {size.caglioti.u.toExponential(2)} tan²θ + {size.caglioti.v.toExponential(2)} tan θ + {size.caglioti.w.toExponential(2)}</span>
            <Button size="sm" variant="outline" onClick={() => set({ caglioti: null })}>Remove calibration</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Button size="sm" variant="outline" onClick={calibrate}>Calibrate from this pattern</Button>
            Only if the selected pattern is a line-profile standard such as LaB₆.
          </div>
        )}
      </Section>
    </div>
  );
}
