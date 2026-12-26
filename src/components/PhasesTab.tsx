import { useMemo, useRef, useState } from 'react';
import type { Dispatch } from 'react';
import { ChevronDown, Eye, EyeOff, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from './ui/button';
import { Notice, Section, SelectField } from './controls';
import { activePeaks } from '../core/analyze';
import { cellMass, density, expandAtoms, formulaOf } from '../core/crystal';
import { parseCIF } from '../core/cif';
import elements from '../core/data/elements.json';
import { phaseLibrary } from '../core/library';
import { matchLines, refineCell, searchPhases, toLines } from '../core/matching';
import type { CellFit, MatchResult } from '../core/matching';
import { angleFromD } from '../core/radiation';
import type { Analysis, Dataset, Phase, Structure } from '../core/types';
import { resolveColor } from '../app/colors';
import { linesOf } from '../app/figure';
import { withError } from '../app/format';
import type { Action } from '../app/state';

interface Props {
  dataset: Dataset;
  analysis: Analysis;
  phases: Phase[];
  references: { d: Dataset; a: Analysis }[];
  dispatch: Dispatch<Action>;
  dark: boolean;
  notify: (text: string, tone?: 'error') => void;
}

export function PhasesTab({ dataset, analysis, phases, references, dispatch, dark, notify }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState('');
  const [pick, setPick] = useState('');
  const library = phaseLibrary();
  const peaks = useMemo(() => activePeaks(analysis.peaks, dataset.excluded), [analysis, dataset.excluded]);
  const range: [number, number] = [analysis.x[0], analysis.x[analysis.x.length - 1]];

  const wanted = useMemo(() => filter.split(/[\s,;]+/).filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1).toLowerCase()), [filter]);
  const unknown = wanted.filter((w) => !(w in elements));
  const ranked = useMemo(() => {
    const pool = library.filter((s) => !wanted.length || s.atoms.every((a) => wanted.includes(a.symbol)));
    return searchPhases(peaks, pool, dataset.radiation, [analysis.x[0], analysis.x[analysis.x.length - 1]]).filter((r) => r.match.score >= 20).slice(0, 8);
  }, [library, wanted, peaks, dataset.radiation, analysis]);

  const addCif = async (files: File[]) => {
    const structures: Structure[] = [];
    for (const f of files) {
      try {
        const s = parseCIF(await f.text(), f.name.replace(/\.cif$/i, ''));
        cellMass(expandAtoms(s));
        structures.push(s);
      } catch (e) {
        notify(`${f.name}: ${(e as Error).message}`, 'error');
      }
    }
    if (structures.length) dispatch({ type: 'addPhases', structures });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-2">
        <Button onClick={() => input.current?.click()}><Upload />Add CIF files</Button>
        <input ref={input} type="file" multiple accept=".cif" className="hidden" aria-label="CIF files" onChange={(e) => { void addCif([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <div className="flex min-w-0 items-end gap-2">
          <div className="w-56">
            <SelectField label="Or from the built-in list" value={pick} onChange={setPick}
              options={[['', 'Choose a phase…'], ...library.map((s, i): [string, string] => [String(i), `${s.name} (${s.formula})`])]} />
          </div>
          <Button variant="outline" disabled={pick === ''} onClick={() => { dispatch({ type: 'addPhases', structures: [library[Number(pick)]] }); setPick(''); }}>Add</Button>
        </div>
      </div>

      {phases.length > 0 && (
        <Section title="Phases in this project">
          <div className="space-y-2">
            {phases.map((p) => <PhaseRow key={p.id} {...{ phase: p, peaks, dataset, range, dispatch, dark }} />)}
          </div>
        </Section>
      )}

      {references.length > 0 && (
        <Section title="Measured references">
          {references.map(({ d, a }) => {
            const lines = activePeaks(a.peaks, d.excluded).map((p) => ({ angle: angleFromD(p.d, dataset.radiation.ka1), relative: p.relative })).filter((l) => Number.isFinite(l.angle));
            const lo = Math.max(range[0], angleFromD(a.peaks[0]?.d ?? 1, dataset.radiation.ka1) - 1);
            const m = matchLines(peaks, lines, [Math.min(lo, range[1]), range[1]]);
            return <details key={d.id} className="rounded-md border p-3 text-sm"><summary className="cursor-pointer"><span className="font-medium">{d.name}</span> · {m ? <Score m={m} /> : 'no comparable peaks'}</summary>{m && <MatchTable m={m} />}</details>;
          })}
        </Section>
      )}

      <Section title="Suggestions from the built-in list">
        <div className="max-w-xs">
          <label htmlFor="elements" className="mb-1 block text-xs text-muted-foreground">Elements that may be present</label>
          <input id="elements" className="field" placeholder="e.g. Ti, O" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {unknown.length > 0 && <p className="mt-1 text-xs text-destructive">Not an element: {unknown.join(', ')}</p>}
        </div>
        {ranked.length ? (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>Phase</th><th>Score</th><th>Lines found</th><th>Pattern explained</th><th>Shift</th><th /></tr></thead>
              <tbody>
                {ranked.map(({ structure: s, match: m }) => (
                  <tr key={s.name}>
                    <td><span className="font-medium">{s.name}</span> <span className="text-muted-foreground">{s.formula}</span></td>
                    <td>
                      <span className="inline-block w-8">{m.score.toFixed(0)}</span>
                      <span className="inline-block h-1.5 w-20 rounded-full bg-secondary align-middle"><span className="block h-full rounded-full bg-primary" style={{ width: `${m.score}%` }} /></span>
                    </td>
                    <td>{(100 * m.found).toFixed(0)}%</td>
                    <td>{(100 * m.explained).toFixed(0)}%</td>
                    <td>{m.shift.toFixed(2)}°</td>
                    <td><Button size="sm" variant="ghost" aria-label={`Add ${s.name}`} onClick={() => dispatch({ type: 'addPhases', structures: [s] })}><Plus />Add</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">Nothing in the list resembles this pattern.</p>}
        <Notice>
          Only {library.length} common phases are checked, so the right answer may not be listed. Phases with similar cells, such as gold, silver and aluminium, can score close together: use what you know of the chemistry. More structures:{' '}
          <a className="text-foreground underline underline-offset-4" href="https://www.crystallography.net/cod/search.html" target="_blank" rel="noopener noreferrer">Crystallography Open Database</a>.
        </Notice>
      </Section>
    </div>
  );
}

const Score = ({ m }: { m: MatchResult }) => <span className="text-muted-foreground">score {m.score.toFixed(0)}, {m.lines.filter((l) => l.peak).length} of {m.lines.length} lines found</span>;

const MatchTable = ({ m }: { m: MatchResult }) => (
  <div className="mt-3 max-h-72 overflow-auto">
    <table className="data-table">
      <thead><tr><th>Line</th><th>Expected 2θ</th><th>I (%)</th><th>Measured 2θ</th><th>Δ after shift</th></tr></thead>
      <tbody>
        {m.lines.map((l, i) => (
          <tr key={i} className={l.peak ? '' : 'text-muted-foreground'}>
            <td>{l.line.label ?? '–'}</td><td>{l.line.angle.toFixed(3)}</td><td>{l.line.relative.toFixed(0)}</td>
            <td>{l.peak ? l.peak.angle.toFixed(3) : 'not found'}</td><td>{l.delta === null ? '' : l.delta.toFixed(3)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

function PhaseRow({ phase, peaks, dataset, range, dispatch, dark }: { phase: Phase; peaks: Analysis['peaks']; dataset: Dataset; range: [number, number]; dispatch: Dispatch<Action>; dark: boolean }) {
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState<'none' | 'zero' | 'displacement'>('displacement');
  const [fit, setFit] = useState<{ key: unknown; result?: CellFit; error?: string } | null>(null);
  const s = phase.structure;
  const [lo, hi] = range;
  const match = useMemo(() => matchLines(peaks, toLines(linesOf(s, dataset.radiation, lo, hi)), [lo, hi]), [peaks, s, dataset.radiation, lo, hi]);
  const current = fit?.key === peaks ? fit : null;
  const run = () => {
    try {
      setFit({ key: peaks, result: refineCell(s, peaks, dataset.radiation, range, { offset }) });
    } catch (e) {
      setFit({ key: peaks, error: (e as Error).message });
    }
  };
  const c = s.cell;
  return (
    <div className="rounded-md border">
      <div className="flex items-center gap-2 p-2">
        <span className="ml-1 h-3 w-3 shrink-0 rounded-full" style={{ background: resolveColor(phase.color, dark) }} />
        <button className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="min-w-0"><span className="font-medium">{s.name}</span> <span className="text-muted-foreground">{s.formula ?? formulaOf(s)} · {s.spaceGroup}</span>{match && <> · <Score m={match} /></>}</span>
          <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
        </button>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={phase.visible ? `Hide ${s.name}` : `Show ${s.name}`} onClick={() => dispatch({ type: 'updatePhase', id: phase.id, change: { visible: !phase.visible } })}>{phase.visible ? <Eye /> : <EyeOff />}</Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${s.name}`} onClick={() => dispatch({ type: 'removePhase', id: phase.id })}><Trash2 /></Button>
      </div>
      {s.warnings.map((w) => <div key={w} className="px-3 pb-2"><Notice tone="warning">{w}</Notice></div>)}
      {open && (
        <div className="space-y-4 border-t p-3 text-sm">
          <p className="text-muted-foreground">
            a = {c.a.toFixed(4)}, b = {c.b.toFixed(4)}, c = {c.c.toFixed(4)} Å; α = {+c.alpha.toFixed(2)}, β = {+c.beta.toFixed(2)}, γ = {+c.gamma.toFixed(2)}°; X-ray density {density(s).toFixed(2)} g/cm³
          </p>
          {match && <MatchTable m={match} />}
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-56"><SelectField label="Angle correction" value={offset} onChange={setOffset} options={[['displacement', 'Sample displacement'], ['zero', 'Zero error'], ['none', 'None']]} /></div>
            <Button variant="outline" onClick={run}>Refine lattice from peaks</Button>
          </div>
          {current?.error && <Notice tone="error">{current.error}</Notice>}
          {current?.result && (
            <div className="space-y-2">
              <p>
                {(['a', 'b', 'c', 'alpha', 'beta', 'gamma'] as const).filter((k) => k in current.result!.errors).map((k) => `${{ alpha: 'α', beta: 'β', gamma: 'γ' }[k as string] ?? k} = ${withError(current.result!.cell[k], current.result!.errors[k], 4)}${k.length > 1 ? '°' : ' Å'}`).join(', ')}
                ; V = {current.result.volume.toFixed(2)} Å³; offset {withError(current.result.offset, current.result.offsetError)}°; RMS misfit {current.result.rms.toFixed(3)}° over {current.result.used.length} peaks.
              </p>
              {Number.isNaN(current.result.errors.a) && <Notice tone="warning">There are only as many peaks as unknowns, so no error can be given.</Notice>}
              <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'updatePhase', id: phase.id, change: { structure: { ...s, cell: current.result!.cell } } })}>Use this cell</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
