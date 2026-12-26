import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Download, FolderOpen, Moon, Redo2, Sun, Undo2, X } from 'lucide-react';
import { Button, buttonVariants } from './components/ui/button';
import { Card } from './components/ui/card';
import { TooltipProvider } from './components/ui/tooltip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './components/ui/dropdown-menu';
import { Empty, Notice, NumberField, SelectField, Toggle } from './components/controls';
import { GuideTab } from './components/GuideTab';
import { PeaksTab } from './components/PeaksTab';
import { PhasesTab } from './components/PhasesTab';
import { figureImage, Plot } from './components/Plot';
import { RefineTab } from './components/RefineTab';
import type { RunState } from './components/RefineTab';
import { Sidebar } from './components/Sidebar';
import { SizeTab } from './components/SizeTab';
import { WaveBackground } from './components/WaveBackground';
import { parseFile } from './core/parsers';
import { defaultRietveldOptions } from './core/rietveld';
import type { RietveldResult } from './core/rietveld';
import type { Analysis, Dataset, Params, Pattern, Role } from './core/types';
import { startRefinement, useAnalyses } from './app/compute';
import { download, patternCsv, peaksCsv, reportHtml } from './app/export';
import { patternFigure, rietveldFigure } from './app/figure';
import { initialHistory, reducer } from './app/state';
import type { Project } from './app/state';
import { autosave, deserialize, loadAutosave, serialize } from './app/session';
import { cn } from './lib/utils';

const TABS = [['peaks', 'Peaks'], ['phases', 'Phases'], ['size', 'Size & strain'], ['refine', 'Refinement'], ['guide', 'Guide']] as const;
type Tab = (typeof TABS)[number][0];
const tabFromHash = (): Tab => {
  const h = window.location.hash.replace(/^#\/?/, '');
  return h === 'about' || h === 'help' ? 'guide' : TABS.find(([t]) => t === h)?.[0] ?? 'peaks';
};

export default function App() {
  const [history, dispatch] = useReducer(reducer, initialHistory);
  const project = history.present;
  const { datasets, phases, params, activeId } = project;
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [messages, setMessages] = useState<{ id: number; text: string; error: boolean }[]>([]);
  const [saved, setSaved] = useState<Project | null>(null);
  const analyses = useAnalyses(datasets, params);

  const notify = useCallback((text: string, tone?: 'error') => {
    const id = Date.now() + Math.random();
    setMessages((m) => [...m.slice(-3), { id, text, error: tone === 'error' }]);
    setTimeout(() => setMessages((m) => m.filter((q) => q.id !== id)), tone === 'error' ? 12000 : 4000);
  }, []);

  useEffect(() => {
    const read = () => setTab(tabFromHash());
    window.addEventListener('hashchange', read);
    void loadAutosave().then(setSaved);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  useEffect(() => {
    if (!datasets.length) return;
    const t = setTimeout(() => void autosave(project), 800);
    return () => clearTimeout(t);
  }, [project, datasets.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const editing = e.target instanceof HTMLElement && e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=color]), textarea');
      if (!(e.ctrlKey || e.metaKey) || editing) return;
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') {
        e.preventDefault();
        dispatch({ type: k === 'y' || e.shiftKey ? 'redo' : 'undo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  };

  const openProject = useCallback((p: Project) => {
    dispatch({ type: 'load', project: p });
    setSaved(null);
  }, []);
  const onFiles = useCallback(async (files: File[], role: Role) => {
    const patterns: Pattern[] = [];
    for (const f of files) {
      try {
        if (/\.json$/i.test(f.name)) {
          openProject(deserialize(await f.text()));
          continue;
        }
        if (/\.cif$/i.test(f.name)) throw new Error('add CIF files in the Phases tab.');
        patterns.push(...parseFile(f.name, new Uint8Array(await f.arrayBuffer())));
      } catch (e) {
        notify(`${f.name}: ${(e as Error).message}`, 'error');
      }
    }
    if (patterns.length) {
      dispatch({ type: 'addPatterns', patterns, role });
      setSaved(null);
      notify(patterns.length === 1 ? `Added ${patterns[0].name}.` : `Added ${patterns.length} patterns.`);
    }
  }, [notify, openProject]);
  const onSample = useCallback(async () => {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}samples/Gold.txt`);
      if (!r.ok) throw new Error();
      dispatch({ type: 'addPatterns', role: 'sample', patterns: parseFile('Gold foil (RRUFF R070279).txt', new Uint8Array(await r.arrayBuffer())) });
      setSaved(null);
    } catch {
      notify('The sample could not be loaded.', 'error');
    }
  }, [notify]);

  const active = datasets.find((d) => d.id === activeId) ?? null;
  const analysis = analyses.get(activeId);
  const problem = analyses.error(activeId);
  const usable = !!analysis && analysis.x.length > 1;
  const visible = datasets.flatMap((d) => {
    const a = d.visible ? analyses.get(d.id) : null;
    return a && a.x.length > 1 ? [{ d, a }] : [];
  });

  // Rietveld
  const [options, setOptions] = useState(defaultRietveldOptions);
  const [run, setRun] = useState<{ running: boolean; stage?: string; rwp?: number; error?: string; result: RietveldResult | null; basis: unknown[]; colors: { name: string; color: string }[]; phaseIds: string[] }>(
    { running: false, result: null, basis: [], colors: [], phaseIds: [] });
  const job = useRef<{ cancel: () => void } | null>(null);
  const chosen = phases.filter((p) => p.visible);
  const basis = [active?.id, active?.x, active?.y, active?.shift, active?.radiation, params.range, ...chosen.map((p) => p.structure)];
  const stale = run.basis.length !== basis.length || run.basis.some((v, i) => v !== basis[i]);
  const refinement: RunState = { ...run, stale, result: run.basis[0] === active?.id ? run.result : null };
  const runRefinement = (axes: Record<string, string>) => {
    if (!active || !analysis) return;
    job.current?.cancel();
    const input = {
      x: analysis.x, y: analysis.raw, structures: chosen.map((p) => p.structure), radiation: active.radiation,
      options: { ...options, caglioti: params.size.caglioti, texture: chosen.map((p) => (axes[p.id] ? (axes[p.id].split(',').map(Number) as [number, number, number]) : null)) },
    };
    const started = startRefinement(input, (stage, rwp) => job.current === started && setRun((r) => ({ ...r, stage, rwp })));
    job.current = started;
    setRun((r) => ({ ...r, running: true, stage: undefined, rwp: undefined, error: undefined }));
    started.promise.then(
      (result) => job.current === started && setRun({ running: false, result, basis, colors: chosen.map((p) => ({ name: p.structure.name, color: p.color })), phaseIds: chosen.map((p) => p.id) }),
      (e: Error) => job.current === started && setRun((r) => ({ ...r, running: false, error: e.message }))
    );
  };
  const cancelRefinement = () => {
    job.current?.cancel();
    job.current = null;
    setRun((r) => ({ ...r, running: false }));
  };
  useEffect(() => () => job.current?.cancel(), []);
  const useCells = () => run.result?.phases.forEach((r, i) => {
    const p = phases.find((q) => q.id === run.phaseIds[i]);
    if (p) dispatch({ type: 'updatePhase', id: p.id, change: { structure: { ...p.structure, cell: r.cell } } });
  });

  const showRietveld = tab === 'refine' && !!refinement.result && !!active;
  const makeFigure = (isDark: boolean) =>
    showRietveld ? rietveldFigure(refinement.result!, run.colors, params.display, active!.radiation.ka1, isDark)
      : patternFigure({ items: visible, active: activeId, phases, display: params.display, dark: isDark });
  // `visible` is rebuilt on every render, so depend on what it is made of.
  const figureKey = visible.flatMap(({ d, a }) => [d, a]);
  const figure = useMemoList(() => makeFigure(dark), [...figureKey, activeId, phases, params.display, dark, showRietveld, refinement.result]);

  const exportImage = async (format: 'svg' | 'png') => {
    try {
      const f = makeFigure(false);
      const url = await figureImage({ ...f, layout: { ...f.layout, paper_bgcolor: '#ffffff', plot_bgcolor: '#ffffff' } }, format);
      download(`xrd-pattern.${format}`, await (await fetch(url)).blob(), format === 'svg' ? 'image/svg+xml' : 'image/png');
    } catch {
      notify('The chart could not be exported.', 'error');
    }
  };
  const exportReport = async () => {
    const f = makeFigure(false);
    const svg = await figureImage(f, 'svg').catch(() => null);
    download('xrd-report.html', reportHtml(project, analyses.get, svg, stale ? null : refinement.result), 'text/html');
  };

  const go = (t: Tab) => {
    window.location.hash = `/${t}`;
    setTab(t);
  };
  const display = (change: Partial<Params['display']>) => dispatch({ type: 'params', section: 'display', change });

  return (
    <TooltipProvider>
      <WaveBackground dark={dark} />
      <div className="mx-auto grid max-w-[1560px] items-start gap-6 p-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:py-10">
        <Sidebar {...{ project, dispatch, dark, onFiles, onSample, notify }} />
        <Card className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-b">
            <nav className="flex max-w-full overflow-x-auto" aria-label="Sections">
              {TABS.map(([t, label]) => (
                <button key={t} onClick={() => go(t)} aria-current={tab === t ? 'page' : undefined}
                  className={cn('-mb-px whitespace-nowrap border-b-2 px-3.5 py-3.5 text-sm font-medium focus-visible:ring-inset', tab === t ? 'border-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                  {label}
                </button>
              ))}
            </nav>
            <div className="flex items-center gap-1 px-2 py-1">
              <Button size="icon" variant="ghost" aria-label="Undo" disabled={!history.past.length} onClick={() => dispatch({ type: 'undo' })}><Undo2 /></Button>
              <Button size="icon" variant="ghost" aria-label="Redo" disabled={!history.future.length} onClick={() => dispatch({ type: 'redo' })}><Redo2 /></Button>
              <ProjectMenu {...{ project, visible, exportImage, exportReport, onFiles }} />
              <Button size="icon" variant="ghost" aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={toggleTheme}>{dark ? <Sun /> : <Moon />}</Button>
            </div>
          </div>

          <div className="space-y-6 p-4 sm:p-8">
            {tab === 'guide' ? <GuideTab /> : !datasets.length ? (
              <div className="max-w-2xl py-6">
                <h2 className="text-3xl leading-tight sm:text-4xl">Fit peaks, identify phases and refine structures, without installing anything.</h2>
                <p className="mt-4 text-muted-foreground">Open a powder diffraction scan to begin. Your data stay on this computer.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  {saved && <Button onClick={() => openProject(saved)}>Continue last session ({saved.datasets.length} pattern{saved.datasets.length > 1 ? 's' : ''})</Button>}
                  <Button variant={saved ? 'outline' : 'default'} onClick={() => void onSample()}>Try sample data</Button>
                  <Button variant="outline" onClick={() => go('guide')}>Read the guide</Button>
                </div>
              </div>
            ) : (
              <>
                {visible.length > 0 && <ChartControls display={params.display} set={display} rietveld={showRietveld} several={visible.length > 1} phases={phases.length > 0} />}
                {visible.length > 0 || showRietveld ? (
                  <div className={cn('transition-opacity', analyses.busy && 'opacity-60')} aria-busy={analyses.busy}>
                    <Plot figure={figure} className="h-[420px] sm:h-[520px]" label="Diffraction pattern" />
                  </div>
                ) : !analyses.busy && <Empty title="Nothing to draw">Every pattern is hidden, or the 2θ limits leave out all the data.</Empty>}
                {problem && <Notice tone="error">{problem}</Notice>}
                {active && usable && (
                  <>
                    <h2 className="border-t pt-6 text-xl">{active.name}</h2>
                    {tab === 'peaks' && <PeaksTab dataset={active} analysis={analysis} dispatch={dispatch} />}
                    {tab === 'phases' && <PhasesTab {...{ dataset: active, analysis, phases, dispatch, dark, notify }} references={referencesFor(datasets, active, analyses.get)} />}
                    {tab === 'size' && <SizeTab {...{ dataset: active, analysis, size: params.size, dispatch, dark, notify }} />}
                    {tab === 'refine' && <RefineTab key={active.id} {...{ analysis, phases: chosen, setOptions, run: refinement }} options={{ ...options, caglioti: params.size.caglioti }} onRun={runRefinement} onCancel={cancelRefinement} onUseCells={useCells} />}
                  </>
                )}
              </>
            )}
          </div>
        </Card>
      </div>
      <div className="fixed bottom-4 right-4 z-50 flex max-w-[min(24rem,calc(100vw-2rem))] flex-col gap-2" role="status" aria-live="polite">
        {messages.map((m) => (
          <div key={m.id} className={cn('flex items-start gap-2 rounded-md px-3 py-2 text-sm shadow-md', m.error ? 'bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground')}>
            <span className="min-w-0 flex-1 break-words">{m.text}</span>
            <button aria-label="Dismiss" onClick={() => setMessages((q) => q.filter((n) => n.id !== m.id))}><X size={16} /></button>
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

/** useMemo for a dependency list whose length varies. */
function useMemoList<T>(make: () => T, deps: unknown[]): T {
  const ref = useRef<{ deps: unknown[]; value: T } | null>(null);
  if (!ref.current || ref.current.deps.length !== deps.length || ref.current.deps.some((d, i) => d !== deps[i])) ref.current = { deps, value: make() };
  return ref.current.value;
}

const referencesFor = (datasets: Dataset[], active: Dataset, get: (id: string) => Analysis | null) =>
  datasets.flatMap((d) => {
    const a = d.role === 'reference' && d.id !== active.id ? get(d.id) : null;
    return a?.peaks.length ? [{ d, a }] : [];
  });

function ProjectMenu({ project, visible, exportImage, exportReport, onFiles }: {
  project: Project; visible: { d: Dataset; a: Analysis }[]; exportImage: (f: 'svg' | 'png') => Promise<void>; exportReport: () => Promise<void>; onFiles: (f: File[], role: Role) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const none = !visible.length;
  const stamp = useMemo(() => new Date().toISOString().slice(0, 10), []);
  return (
    <>
      <input ref={input} type="file" accept=".json" className="hidden" aria-label="Project file" onChange={(e) => { onFiles([...(e.target.files ?? [])], 'sample'); e.target.value = ''; }} />
      <DropdownMenu>
        <DropdownMenuTrigger className={buttonVariants({ variant: 'ghost' })}><Download />Export</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Results</DropdownMenuLabel>
          <DropdownMenuItem disabled={none} onClick={() => void exportReport()}>Report (HTML)</DropdownMenuItem>
          <DropdownMenuItem disabled={none} onClick={() => download('xrd-peaks.csv', peaksCsv(visible), 'text/csv')}>Peak table (CSV)</DropdownMenuItem>
          <DropdownMenuItem disabled={none} onClick={() => download('xrd-patterns.csv', patternCsv(visible), 'text/csv')}>Processed patterns (CSV)</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Chart</DropdownMenuLabel>
          <DropdownMenuItem disabled={none} onClick={() => void exportImage('svg')}>SVG</DropdownMenuItem>
          <DropdownMenuItem disabled={none} onClick={() => void exportImage('png')}>PNG, 3000 px wide</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Project</DropdownMenuLabel>
          <DropdownMenuItem disabled={!project.datasets.length} onClick={() => download(`xrd-project-${stamp}.json`, serialize(project), 'application/json')}>Save project file</DropdownMenuItem>
          <DropdownMenuItem onClick={() => input.current?.click()}><FolderOpen size={14} />Open project file…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function ChartControls({ display: d, set, rietveld, several, phases }: { display: Params['display']; set: (c: Partial<Params['display']>) => void; rietveld: boolean; several: boolean; phases: boolean }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <SelectField label="Horizontal axis" value={d.axis} onChange={(axis) => set({ axis })} options={[['2theta', '2θ'], ['d', 'd-spacing'], ['q', 'Q']]} />
        <SelectField label="Intensity scale" value={d.scale} onChange={(scale) => set({ scale })} options={[['linear', 'Linear'], ['sqrt', 'Square root'], ['log', 'Logarithmic']]} />
        {!rietveld && <SelectField label="Normalise" value={d.normalize} onChange={(normalize) => set({ normalize })} options={[['none', 'Off'], ['max', 'To maximum'], ['area', 'To area']]} />}
        {!rietveld && several && <SelectField label="Arrange" value={d.mode} onChange={(mode) => set({ mode })} options={[['overlay', 'Overlay'], ['waterfall', 'Waterfall']]} />}
        {!rietveld && several && d.mode === 'waterfall' && <NumberField label="Step (% of tallest)" value={d.offset} min={0} max={200} step={5} onChange={(v) => set({ offset: v! })} />}
      </div>
      {!rietveld && (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Toggle label="Peaks" checked={d.showPeaks} onChange={(showPeaks) => set({ showPeaks })} />
          <Toggle label="Peak fit" checked={d.showFit} onChange={(showFit) => set({ showFit })} />
          <Toggle label="Background" checked={d.showBackground} onChange={(showBackground) => set({ showBackground })} />
          {phases && <Toggle label="hkl labels" checked={d.showHkl} onChange={(showHkl) => set({ showHkl })} />}
        </div>
      )}
    </div>
  );
}
