import { useState } from 'react';
import { Button } from './ui/button';
import { Empty, Notice, NumberField, Section, SelectField, Stat, Toggle } from './controls';
import type { RietveldOptions, RietveldResult } from '../core/rietveld';
import type { Analysis, Phase } from '../core/types';
import { withError } from '../app/format';
import { download, rietveldCsv } from '../app/export';

export interface RunState {
  running: boolean;
  stage?: string;
  rwp?: number;
  error?: string;
  result: RietveldResult | null;
  /** The data or phases changed since the result was computed. */
  stale: boolean;
}

const AXES: [string, string][] = [['', 'Random'], ['0,0,1', '001'], ['1,0,0', '100'], ['0,1,0', '010'], ['1,1,0', '110'], ['1,1,1', '111']];

export function RefineTab({ analysis, phases, options, setOptions, run, onRun, onCancel, onUseCells }: {
  analysis: Analysis; phases: Phase[]; options: RietveldOptions; setOptions: (o: RietveldOptions) => void; run: RunState;
  onRun: (axes: Record<string, string>) => void; onCancel: () => void; onUseCells: () => void;
}) {
  const [axes, setAxes] = useState<Record<string, string>>({});
  if (!phases.length) return <Empty title="Add a phase first">A Rietveld refinement fits a pattern calculated from crystal structures. Add each phase in your sample in the Phases tab, from a CIF file or the built-in list.</Empty>;
  const set = (c: Partial<RietveldOptions>) => setOptions({ ...options, ...c });
  const r = run.result;
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Fits the raw pattern ({analysis.x.length.toLocaleString()} points) with {phases.map((p) => p.structure.name).join(', ')}. Hide a phase in the Phases tab to leave it out.
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <NumberField label="Background terms" value={options.backgroundTerms} min={1} max={20} integer onChange={(v) => set({ backgroundTerms: v! })} hint="Chebyshev polynomial. Use as few as follow the background." />
        <SelectField label="Angle correction" value={options.offset} onChange={(offset) => set({ offset })} options={[['displacement', 'Sample displacement'], ['zero', 'Zero error'], ['none', 'None']]} />
        {phases.map((p) => (
          <SelectField key={p.id} label={`Texture axis, ${p.structure.name}`} value={axes[p.id] ?? ''} onChange={(v) => setAxes({ ...axes, [p.id]: v })} options={AXES} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Toggle label="Unit cells" checked={options.refineCell} onChange={(refineCell) => set({ refineCell })} />
        <Toggle label="Peak widths" checked={options.refineProfile} onChange={(refineProfile) => set({ refineProfile })} />
        <Toggle label="Displacement (B)" checked={options.refineB} onChange={(refineB) => set({ refineB })} hint="One overall change per phase, added to the B values in the structure. Turn it on last: it correlates with scale and background." />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {run.running ? <Button variant="outline" onClick={onCancel}>Cancel</Button> : <Button onClick={() => onRun(axes)}>Run refinement</Button>}
        <span className="text-sm text-muted-foreground" role="status">
          {run.running ? `${run.stage ?? 'Starting'}…${run.rwp ? ` Rwp ${(100 * run.rwp).toFixed(1)}%` : ''}` : ''}
        </span>
      </div>
      {run.error && <Notice tone="error">{run.error}</Notice>}
      {r && (
        <Section title="Result" action={<div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onUseCells} disabled={run.stale}>Use refined cells</Button>
          <Button size="sm" variant="outline" onClick={() => download('rietveld.csv', rietveldCsv(r), 'text/csv')}>Export curve</Button>
        </div>}>
          {run.stale && <Notice tone="warning">The data or phases have changed since this refinement. Run it again to update.</Notice>}
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Stat label="Rwp" value={`${(100 * r.rwp).toFixed(2)}%`} note={`expected ${(100 * r.rexp).toFixed(2)}%`} />
            <Stat label="Goodness of fit" value={r.gof.toFixed(2)} note="1 is ideal" />
            <Stat label="Offset" value={`${withError(r.offset, r.offsetError)}°`} />
            <Stat label="Parameters" value={r.parameters} note={r.converged ? `converged, ${r.iterations} cycles` : 'not converged'} />
          </div>
          {r.warnings.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>Phase</th>{r.phases.length > 1 && <th>Weight %</th>}<th>Cell (Å, °)</th><th>R(Bragg)</th><th>Texture r</th><th>ΔB (Å²)</th><th>Size (nm)</th><th>Strain (10⁻³)</th></tr></thead>
              <tbody>
                {r.phases.map((p, i) => (
                  <tr key={i}>
                    <td className="font-medium">{p.name}</td>
                    {r.phases.length > 1 && <td>{withError(p.weight, p.weightError, 1)}</td>}
                    <td>{Object.entries(p.cellErrors).map(([k, e]) => `${{ alpha: 'α', beta: 'β', gamma: 'γ' }[k] ?? k} ${withError(p.cell[k as 'a'], e, 4)}`).join(', ')}</td>
                    <td>{(100 * p.rBragg).toFixed(1)}%</td>
                    <td>{p.texture === null ? '–' : withError(p.texture, p.textureError)}</td>
                    <td>{options.refineB ? withError(p.b, p.bError, 2) : '–'}</td>
                    <td>{p.size?.toFixed(0) ?? '–'}</td>
                    <td>{p.strain === null ? '–' : (1e3 * p.strain).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Notice>
            {r.phases.length > 1 ? 'Weight fractions add up to 100% over these phases only; amorphous or unlisted material is not counted. ' : ''}
            Errors are statistical and usually too small by a factor of two or more. {options.caglioti ? '' : 'Size and strain need an instrument calibration (Size & strain tab).'}
          </Notice>
        </Section>
      )}
    </div>
  );
}
