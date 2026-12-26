import { useCallback, useRef, useState } from 'react';
import type { Dispatch } from 'react';
import { useDropzone } from 'react-dropzone';
import { Eye, EyeOff, FlaskConical, Trash2, Upload } from 'lucide-react';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { NumberField, Section, SelectField, Toggle } from './controls';
import { ACCEPTED, parseText } from '../core/parsers';
import { RADIATIONS } from '../core/radiation';
import type { Dataset, Params, Radiation, Role } from '../core/types';
import { resolveColor } from '../app/colors';
import type { Action, Project } from '../app/state';
import { cn } from '../lib/utils';

interface Props {
  project: Project;
  dispatch: Dispatch<Action>;
  dark: boolean;
  onFiles: (files: File[], role: Role) => void;
  onSample: () => void;
  notify: (text: string, tone?: 'error') => void;
}

export function Sidebar({ project, dispatch, dark, onFiles, onSample, notify }: Props) {
  const { datasets, params, activeId } = project;
  const active = datasets.find((d) => d.id === activeId);
  const [settings, setSettings] = useState(false);
  return (
    <Card className="space-y-6 p-6">
      <header>
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 256 256" aria-hidden className="h-9 w-9 shrink-0">
            <g transform="translate(-24.7 -23.51) scale(1.193)">
              <path className="fill-foreground" d="M168 24H212V146A84 84 0 0 1 44 146V134H88V146A40 40 0 0 0 168 146Z" />
              <circle className="fill-gold" cx="128" cy="152" r="22" />
            </g>
          </svg>
          <h1 className="text-2xl">XRD Analyzer</h1>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Powder diffraction in your browser. Files stay on your computer. By{' '}
          <a className="text-foreground underline underline-offset-4" href="https://jovenpaoloangeles.github.io/">Joven Paolo Angeles</a>.
        </p>
      </header>
      <DataSection {...{ datasets, activeId, dispatch, dark, onFiles, onSample, notify }} />
      {active && (
        <>
          {/* On small screens the settings fold away so that the chart stays near the top. */}
          <Button variant="outline" className="w-full lg:hidden" aria-expanded={settings} onClick={() => setSettings((v) => !v)}>
            {settings ? 'Hide settings' : 'Pattern and processing settings'}
          </Button>
          <div className={cn('space-y-6 lg:block', !settings && 'hidden')}>
            <PatternSettings key={active.id} dataset={active} dispatch={dispatch} dark={dark} />
            <Processing params={params} dispatch={dispatch} />
          </div>
        </>
      )}
    </Card>
  );
}

function DataSection({ datasets, activeId, dispatch, dark, onFiles, onSample, notify }: Omit<Props, 'project'> & { datasets: Dataset[]; activeId: string | null }) {
  const [role, setRole] = useState<Role>('sample');
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const onDrop = useCallback((files: File[]) => files.length && onFiles(files, role), [onFiles, role]);
  const { getRootProps, getInputProps, open, isDragActive } = useDropzone({ onDrop, noClick: true, noKeyboard: true });
  const paste = () => {
    try {
      dispatch({ type: 'addPatterns', patterns: [parseText(text, 'Pasted pattern')], role });
      setText('');
      setPasting(false);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };
  return (
    <Section title="Patterns">
      <div {...getRootProps()} className={cn('rounded-md border border-dashed border-input p-4 text-center', isDragActive && 'border-foreground bg-accent')}>
        <input {...getInputProps({ 'aria-label': 'Pattern files' })} />
        <Button onClick={open}><Upload />Open files</Button>
        <p className="mt-2 text-xs text-muted-foreground">or drop them here: {ACCEPTED.slice(0, 5).join(' ')} .xrdml .ras .raw .brml</p>
        <div className="mt-3 flex justify-center gap-4 text-xs" role="radiogroup" aria-label="Add files as">
          {(['sample', 'reference'] as const).map((r) => (
            <label key={r} className="flex cursor-pointer items-center gap-1.5">
              <input type="radio" name="role" className="accent-foreground" checked={role === r} onChange={() => setRole(r)} />
              {r === 'sample' ? 'Sample' : 'Reference'}
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setPasting((v) => !v)} aria-expanded={pasting}>Paste data</Button>
        <Button variant="outline" size="sm" onClick={onSample}><FlaskConical />Try sample data</Button>
      </div>
      {pasting && (
        <div className="space-y-2">
          <textarea
            className="field h-28 py-2 font-mono text-xs"
            aria-label="Pattern data"
            placeholder={'20.00  153\n20.02  148\n20.04  160'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button size="sm" disabled={!text.trim()} onClick={paste}>Add pasted data</Button>
        </div>
      )}
      <ul className="space-y-1">
        {datasets.map((d) => (
          <li key={d.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5', d.id === activeId && 'bg-accent')}>
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: resolveColor(d.color, dark) }} />
            <button className="min-w-0 flex-1 text-left text-sm" aria-pressed={d.id === activeId} onClick={() => dispatch({ type: 'select', id: d.id })}>
              <span className="block truncate font-medium" title={d.name}>{d.name}</span>
              <span className="text-xs text-muted-foreground">{d.role === 'sample' ? 'Sample' : 'Reference'} · {d.x.length.toLocaleString()} points</span>
            </button>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={d.visible ? `Hide ${d.name}` : `Show ${d.name}`} onClick={() => dispatch({ type: 'updateDataset', id: d.id, change: { visible: !d.visible } })}>
              {d.visible ? <Eye /> : <EyeOff />}
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${d.name}`} onClick={() => dispatch({ type: 'removeDataset', id: d.id })}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function PatternSettings({ dataset: d, dispatch, dark }: { dataset: Dataset; dispatch: Dispatch<Action>; dark: boolean }) {
  const change = (c: Partial<Dataset>) => dispatch({ type: 'updateDataset', id: d.id, change: c });
  const colorTimer = useRef<number>();
  const known = RADIATIONS.some((r) => r.name === d.radiation.name && r.ka1 === d.radiation.ka1);
  const custom = (c: Partial<Radiation>) => change({ radiation: { ...d.radiation, name: 'Custom', anode: undefined, ...c } });
  return (
    <Section title="Selected pattern">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="pattern-name" className="mb-1 block text-xs text-muted-foreground">Name</label>
          <input id="pattern-name" className="field" value={d.name} onChange={(e) => change({ name: e.target.value })} />
        </div>
        <input
          type="color"
          aria-label="Line colour"
          className="h-9 w-10 rounded-md border border-input bg-card p-1"
          value={resolveColor(d.color, dark)}
          onChange={(e) => {
            const color = e.target.value;
            clearTimeout(colorTimer.current);
            colorTimer.current = window.setTimeout(() => change({ color }), 120);
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Radiation"
          value={known ? d.radiation.name : 'Custom'}
          options={[...RADIATIONS.map((r): [string, string] => [r.name, r.name]), ['Custom', 'Custom']]}
          onChange={(name) => {
            const r = RADIATIONS.find((q) => q.name === name);
            if (r) change({ radiation: r });
            else custom({ ka2: undefined, ratio: undefined });
          }}
        />
        <SelectField label="Role" value={d.role} options={[['sample', 'Sample'], ['reference', 'Reference']]} onChange={(role) => change({ role })} />
        {!known && <NumberField label="Wavelength (Å)" value={d.radiation.ka1} min={0.1} max={5} onChange={(v) => v && custom({ ka1: v, ka2: undefined, ratio: undefined })} />}
        <NumberField label="2θ offset (°)" value={d.shift} min={-5} max={5} step={0.01} onChange={(v) => change({ shift: v ?? 0 })} hint="Subtracted from every angle. Use it to correct a known zero error." />
      </div>
      {d.notes?.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
    </Section>
  );
}

function Processing({ params, dispatch }: { params: Params; dispatch: Dispatch<Action> }) {
  const set = <K extends keyof Params>(section: K, change: Partial<Params[K]>) => dispatch({ type: 'params', section, change: change as Partial<Params[keyof Params]> });
  const { background: b, smoothing: s, peaks: p, range } = params;
  return (
    <>
      <Section title="Processing" action={<Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'resetParams' })}>Reset</Button>}>
        <Toggle label="Subtract background" checked={b.enabled} onChange={(enabled) => set('background', { enabled })} />
        {b.enabled && (
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Method" value={b.method} onChange={(method) => set('background', { method })}
              options={[['snip', 'SNIP'], ['rolling', 'Rolling ball'], ['sliding', 'Sliding minimum'], ['spline', 'Spline'], ['polynomial', 'Polynomial']]} />
            {b.method === 'polynomial' ? (
              <NumberField label="Order" value={b.order} min={0} max={12} integer onChange={(v) => set('background', { order: v! })} />
            ) : (
              <NumberField label="Width (°)" value={b.width} min={0.1} max={60} step={0.5} onChange={(v) => set('background', { width: v! })} hint="Should be wider than the base of your widest peak. Raise it if peaks are being eaten." />
            )}
          </div>
        )}
        <Toggle label="Smooth" checked={s.enabled} onChange={(enabled) => set('smoothing', { enabled })} hint="Savitzky–Golay, for display and export. Peaks are always fitted to the unsmoothed data, because smoothing widens them." />
        {s.enabled && (
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Window (points)" value={s.window} min={3} max={201} integer step={2} onChange={(v) => set('smoothing', { window: v! })} />
            <NumberField label="Polynomial order" value={s.order} min={0} max={6} integer onChange={(v) => set('smoothing', { order: v! })} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="2θ from (°)" value={range.min} min={0} max={180} optional placeholder="start" onChange={(min) => set('range', { min })} />
          <NumberField label="2θ to (°)" value={range.max} min={0} max={180} optional placeholder="end" onChange={(max) => set('range', { max })} />
        </div>
      </Section>
      <Section title="Peak detection">
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Signal / noise" value={p.snr} min={1} max={1000} step={1} onChange={(v) => set('peaks', { snr: v! })} hint="How far a peak must rise above the local noise. Lower finds weaker peaks and more false ones." />
          <NumberField label="Min. height (%)" value={p.minHeight} min={0} max={100} step={0.5} onChange={(v) => set('peaks', { minHeight: v! })} />
          <NumberField label="Min. distance (°)" value={p.minDistance} min={0} max={20} step={0.05} onChange={(v) => set('peaks', { minDistance: v! })} />
        </div>
        <Toggle label="Model Kα2" checked={p.stripKa2} onChange={(stripKa2) => set('peaks', { stripKa2 })} hint="Fits each peak as a Kα1 + Kα2 pair. Turn it off if your data were measured with, or stripped to, Kα1." />
      </Section>
    </>
  );
}
