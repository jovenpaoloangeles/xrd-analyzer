import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import gold from '../../public/samples/Gold.txt?raw';
import { analyze, defaultParams } from '../core/analyze';
import { phaseLibrary } from '../core/library';
import { refine } from '../core/rietveld';
import { RADIATIONS } from '../core/radiation';
import { nextColor, resolveColor } from './colors';
import { patternCsv, peaksCsv, reportHtml } from './export';
import { patternFigure } from './figure';
import { csvCell, withError } from './format';
import { deserialize, serialize } from './session';
import { initialHistory, reducer } from './state';
import type { Action } from './state';
import type { Request } from './compute.worker';

vi.mock('../components/Plot', () => ({ Plot: ({ label }: { label: string }) => <div role="figure" aria-label={label} />, figureImage: async () => 'data:,' }));

/** Runs jobs in place of the browser's worker. */
class InlineWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  terminate() {}
  postMessage(m: Request) {
    setTimeout(() => {
      try {
        this.onmessage?.({ data: { id: m.id, ok: true, result: m.kind === 'analyze' ? analyze(m.input, m.params) : refine(m.input) } });
      } catch (e) {
        this.onmessage?.({ data: { id: m.id, ok: false, error: (e as Error).message } });
      }
    });
  }
}

const pattern = { name: '=Evil, "name" <b>', x: [1, 2, 3, 4, 5, 6], y: [1, 1, 9, 1, 1, 1] };
const run = (...actions: Action[]) => actions.reduce(reducer, initialHistory);

describe('project state', () => {
  const h = run({ type: 'addPatterns', patterns: [pattern], role: 'sample' });
  const id = h.present.activeId!;
  it('undoes and redoes', () => {
    const removed = reducer(h, { type: 'removeDataset', id });
    expect(removed.present.datasets).toHaveLength(0);
    const back = reducer(removed, { type: 'undo' });
    expect(back.present.datasets).toHaveLength(1);
    expect(reducer(back, { type: 'redo' }).present.datasets).toHaveLength(0);
    expect(run({ type: 'undo' }, { type: 'redo' })).toEqual(initialHistory);
  });
  it('merges quick edits of one field into one step', () => {
    const e = ['a', 'ab', 'abc'].reduce((s, name) => reducer(s, { type: 'updateDataset', id, change: { name } }), h);
    expect(reducer(e, { type: 'undo' }).present.datasets[0].name).toBe(pattern.name);
  });
  it('toggles peaks', () => {
    const on = reducer(h, { type: 'togglePeak', id, angle: 3 });
    expect(on.present.datasets[0].excluded).toEqual([3]);
    expect(reducer(on, { type: 'togglePeak', id, angle: 3.01 }).present.datasets[0].excluded).toEqual([]);
  });
  it('hands out distinct colours, then grey', () => {
    const many = run({ type: 'addPatterns', patterns: Array(9).fill(pattern), role: 'sample' }).present.datasets;
    expect(new Set(many.slice(0, 8).map((d) => d.color)).size).toBe(8);
    expect(many[8].color).toBe('grey');
    expect(nextColor([])).toBe('0');
    expect(resolveColor('#123456', true)).toBe('#123456');
  });
});

describe('project files', () => {
  const p = run({ type: 'addPatterns', patterns: [pattern], role: 'sample' }, { type: 'addPhases', structures: [phaseLibrary()[0]] }, { type: 'params', section: 'peaks', change: { snr: 9 } }).present;
  it('survive a round trip', () => {
    const q = deserialize(serialize(p));
    expect(q.params).toEqual(p.params);
    expect(q.phases[0].structure.cell).toEqual(p.phases[0].structure.cell);
    expect(q.datasets[0]).toMatchObject({ x: pattern.x, name: pattern.name });
  });
  it('fall back to defaults for bad settings and reject bad data', () => {
    const bad = JSON.parse(serialize(p));
    bad.project.params = { background: { method: 'magic', width: 'wide' }, size: { caglioti: { u: 'x' } } };
    expect(deserialize(JSON.stringify(bad)).params).toEqual(defaultParams);
    bad.project.datasets[0].y = [1];
    expect(() => deserialize(JSON.stringify(bad))).toThrow(/damaged/);
    expect(() => deserialize('{}')).toThrow(/not an XRD/);
    expect(() => deserialize('nope')).toThrow(/not a project/);
  });
});

describe('output', () => {
  it('writes standard uncertainties', () => {
    expect([withError(4.07812, 0.0007), withError(38.293, 0.0011), withError(1245.4, 22), withError(5, 0.096), withError(NaN), withError(2.5)]).toEqual(['4.0781(7)', '38.293(1)', '1245(22)', '5.0(1)', '–', '2.500']);
  });
  it('escapes names in tables and reports', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    const project = run({ type: 'addPatterns', patterns: [pattern], role: 'sample' }).present;
    const d = project.datasets[0];
    const a = analyze(d, defaultParams);
    expect(patternCsv([{ d, a }]).split('\r\n')[1]).toMatch(/^"'=Evil, ""name"" <b>",1,1,/);
    expect(peaksCsv([{ d, a }])).toContain('FWHM');
    const html = reportHtml(project, () => a, null, null);
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>');
    expect(html).toContain('SNIP, width 4°');
  });
  it('draws every axis and scale without invalid numbers', () => {
    const project = run({ type: 'addPatterns', patterns: [pattern, pattern], role: 'sample' }, { type: 'addPhases', structures: [phaseLibrary()[0]] }).present;
    const items = project.datasets.map((d) => ({ d: { ...d, x: d.x.map((v) => v * 15) }, a: analyze({ ...d, x: d.x.map((v) => v * 15), radiation: RADIATIONS[0] }, defaultParams) }));
    for (const axis of ['2theta', 'd', 'q'] as const)
      for (const scale of ['linear', 'sqrt', 'log'] as const) {
        const f = patternFigure({ items, active: project.activeId, phases: project.phases, dark: false, display: { ...defaultParams.display, axis, scale, mode: 'waterfall', showBackground: true } });
        for (const t of f.data) for (const v of [...(t.x as unknown[]), ...(t.y as unknown[])]) expect(v === null || Number.isFinite(v)).toBe(true);
      }
  });
});

describe('interface', () => {
  beforeEach(() => {
    vi.stubGlobal('Worker', InlineWorker);
    vi.stubGlobal('fetch', async () => new Response(gold));
    window.location.hash = '';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('goes from sample data to a refined phase', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole('button', { name: 'Try sample data' })[0]);
    expect(await screen.findByRole('cell', { name: '38.293(1)' }, { timeout: 5000 })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Phases' }));
    await user.click(screen.getByRole('button', { name: 'Add Gold' }));
    expect(screen.getByText(/5 of 5 lines found/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Refinement' }));
    await user.click(screen.getByRole('button', { name: 'Run refinement' }));
    await waitFor(() => expect(screen.getByText('Goodness of fit')).toBeInTheDocument(), { timeout: 10000 });
    expect(screen.getByText(/a 4\.078/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Gold foil (RRUFF R070279)' }));
    expect(screen.getByText(/without installing anything/)).toBeInTheDocument();
  }, 20000);

  it('loads pasted data only when asked, and says what is wrong', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Paste data' }));
    await user.type(screen.getByLabelText('Pattern data'), '10 5');
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add pasted data' }));
    expect(within(screen.getByRole('status')).getByText(/Fewer than five/)).toBeInTheDocument();
  });

  it('opens the guide from old links', () => {
    window.location.hash = '#/about';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Saving your work' })).toBeInTheDocument();
  });
});
