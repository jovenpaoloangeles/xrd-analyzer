import { hklLabel } from '../core/matching';
import { powderLines } from '../core/crystal';
import { dFromAngle, qFromAngle } from '../core/radiation';
import type { RietveldResult } from '../core/rietveld';
import type { Analysis, Dataset, Params, Phase, Radiation, Reflection, Structure } from '../core/types';
import { isExcluded } from '../core/analyze';
import type { Figure } from '../components/Plot';
import { resolveColor } from './colors';

const ink = (dark: boolean) => ({
  primary: dark ? '#fafafa' : '#1f1f1f',
  secondary: dark ? '#adadad' : '#6b6b6b',
  grid: dark ? '#383838' : '#e7e7e7',
  axis: dark ? '#575757' : '#c2c2c2',
  surface: dark ? '#292929' : '#ffffff',
});

export const baseLayout = (dark: boolean) => {
  const c = ink(dark);
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: '"Geist Variable", Geist, system-ui, sans-serif', size: 13, color: c.secondary },
    hoverlabel: { bgcolor: c.surface, bordercolor: c.axis, font: { family: '"Geist Variable", Geist, system-ui, sans-serif', color: c.primary, size: 12 } },
    modebar: { bgcolor: 'rgba(0,0,0,0)', color: c.secondary, activecolor: c.primary },
    margin: { t: 8, l: 64, r: 16, b: 48 },
  };
};
const axis = (dark: boolean, title: string, more: Record<string, unknown> = {}) => {
  const c = ink(dark);
  return { title: { text: title, standoff: 10 }, gridcolor: c.grid, linecolor: c.axis, zeroline: false, automargin: true, ...more };
};

const reference = new WeakMap<Structure, Map<string, Reflection[]>>();
/** Powder lines, remembered per structure because the chart redraws often. */
export function linesOf(s: Structure, r: Radiation, min: number, max: number): Reflection[] {
  const key = `${r.ka1}:${r.anode}:${min.toFixed(1)}:${max.toFixed(1)}`;
  let m = reference.get(s);
  if (!m) reference.set(s, (m = new Map()));
  let v = m.get(key);
  if (!v) {
    try {
      v = powderLines(s, r, Math.max(0.5, min), max);
    } catch {
      v = [];
    }
    m.set(key, v);
  }
  return v;
}

const AXES = { '2theta': '2θ (°)', d: 'd (Å)', q: 'Q (Å⁻¹)' };

function converter(kind: Params['display']['axis'], lambda: number) {
  if (kind === 'd') return (a: number) => dFromAngle(a, lambda);
  if (kind === 'q') return (a: number) => qFromAngle(a, lambda);
  return (a: number) => a;
}
const xAxis = (dark: boolean, kind: Params['display']['axis']) =>
  axis(dark, AXES[kind], kind === 'd' ? { type: 'log', autorange: 'reversed' } : {});

interface PatternOptions {
  items: { d: Dataset; a: Analysis }[];
  active: string | null;
  phases: Phase[];
  display: Params['display'];
  dark: boolean;
}

export function patternFigure({ items, active, phases, display, dark }: PatternOptions): Figure {
  const c = ink(dark);
  const data: Figure['data'] = [];
  const shown = items.map(({ d, a }) => {
    const y = display.showBackground ? a.smoothed : a.net;
    let top = 0;
    let area = 0;
    y.forEach((v, i) => {
      top = Math.max(top, v);
      if (i) area += Math.max(0, v) * (a.x[i] - a.x[i - 1]);
    });
    const factor = display.normalize === 'max' ? 100 / (top || 1) : display.normalize === 'area' ? 100 / (area || 1) : 1;
    return { d, a, y, factor, top: top * factor };
  });
  const tallest = Math.max(...shown.map((s) => s.top), 1e-9);
  // Anything below this is noise on a logarithmic axis.
  const floor = tallest * 1e-4;
  const root = (v: number) => Math.sign(v) * Math.sqrt(Math.abs(v));
  const full = display.scale === 'sqrt' ? root(tallest) : tallest;

  shown.forEach(({ d, a, y, factor }, k) => {
    const color = resolveColor(d.color, dark);
    const convert = converter(display.axis, d.radiation.ka1);
    const step = display.mode === 'waterfall' ? (k * display.offset) / 100 : 0;
    const place = (v: number) =>
      display.scale === 'log' ? Math.max(v * factor, floor) * 10 ** (step * 4) : (display.scale === 'sqrt' ? root(v * factor) : v * factor) + step * full;
    const x = a.x.map(convert);
    data.push({
      x, y: y.map(place), customdata: y, type: 'scatter', mode: 'lines', name: d.name, legendgroup: d.id,
      line: { color, width: 1.5 }, hovertemplate: '%{customdata:.4~g}',
    });
    if (display.showBackground)
      data.push({ x, y: a.background.map(place), type: 'scatter', mode: 'lines', name: 'Background', legendgroup: d.id, showlegend: d.id === active, hoverinfo: 'skip', line: { color: c.secondary, width: 1.5, dash: 'dot' } });
    if (d.id === active && display.showFit && a.peaks.some((p) => p.fitted))
      data.push({
        x, y: a.fit.map((v, i) => (Number.isFinite(v) ? place(v + (display.showBackground ? a.background[i] : 0)) : null)),
        type: 'scatter', mode: 'lines', name: 'Peak fit', legendgroup: d.id, hoverinfo: 'skip', line: { color: c.primary, width: 1.25, dash: 'dash' },
      });
    if (display.showPeaks && a.peaks.length) {
      const peaks = a.peaks.filter((p) => !isExcluded(p, d.excluded));
      const at = peaks.map((p) => {
        let i = a.x.findIndex((v) => v >= p.angle);
        if (i < 0) i = a.x.length - 1;
        // The curve's top includes the Kα2 share and neighbours, so it is higher than the fitted Kα1 height.
        const top = Number.isFinite(a.fit[i]) ? Math.max(a.fit[i], p.height) : p.height;
        return place(top + (display.showBackground ? a.background[i] : 0));
      });
      data.push({
        x: peaks.map((p) => convert(p.angle)), y: at, type: 'scatter', mode: 'markers', name: `${d.name} peaks`, legendgroup: d.id, showlegend: false, cliponaxis: false,
        marker: { symbol: 'triangle-down', size: 9, color, line: { color: c.surface, width: 1 } },
        text: peaks.map((p) => `${p.angle.toFixed(3)}° · d ${p.d.toFixed(4)} Å · FWHM ${p.fwhm.toFixed(3)}°`), hovertemplate: 'Peak %{text}<extra></extra>',
      });
    }
  });

  const host = items.find((i) => i.d.id === active) ?? items[0];
  const rows = host ? phases.filter((p) => p.visible) : [];
  const share = Math.min(0.42, rows.length * 0.12);
  rows.forEach((p, r) => {
    const { a, d } = host;
    const lines = linesOf(p.structure, d.radiation, a.x[0], a.x[a.x.length - 1]).filter((l) => l.relative >= 0.5);
    const convert = converter(display.axis, d.radiation.ka1);
    const color = resolveColor(p.color, dark);
    const base = -r - 1;
    const x: (number | null)[] = [];
    const y: (number | null)[] = [];
    lines.forEach((l) => {
      x.push(convert(l.angle), convert(l.angle), null);
      y.push(base, base + 0.12 + 0.48 * Math.sqrt(l.relative / 100), null);
    });
    data.push({ x, y, yaxis: 'y2', type: 'scatter', mode: 'lines', name: p.structure.name, legendgroup: p.id, line: { color, width: 2 }, hoverinfo: 'skip' });
    // Label the strongest lines, leaving out any that would collide.
    const span = Math.abs(convert(a.x[a.x.length - 1]) - convert(a.x[0]));
    const labelled: Reflection[] = [];
    if (display.showHkl)
      for (const l of [...lines].sort((m, n) => n.relative - m.relative)) {
        if (l.relative < 3) break;
        if (labelled.every((q) => Math.abs(convert(q.angle) - convert(l.angle)) > span * 0.035)) labelled.push(l);
      }
    data.push({
      x: lines.map((l) => convert(l.angle)), y: lines.map((l) => base + 0.12 + 0.48 * Math.sqrt(l.relative / 100)), yaxis: 'y2', type: 'scatter', mode: 'markers+text',
      showlegend: false, legendgroup: p.id, marker: { size: 10, opacity: 0 }, textposition: 'top center', textfont: { size: 10, color: c.secondary }, cliponaxis: false,
      text: lines.map((l) => (labelled.includes(l) ? hklLabel(l) : '')),
      customdata: lines.map((l) => `${p.structure.name} (${hklLabel(l)}) · ${l.angle.toFixed(3)}° · I ${l.relative.toFixed(0)}`), hovertemplate: '%{customdata}<extra></extra>',
    });
  });

  const unit = display.normalize === 'max' ? 'Intensity (% of maximum)' : display.normalize === 'area' ? 'Intensity (area = 100)' : 'Intensity';
  return {
    data,
    layout: {
      ...baseLayout(dark),
      uirevision: `${display.axis}`,
      hovermode: 'x unified',
      showlegend: data.filter((t) => t.showlegend !== false).length > 1,
      legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', font: { color: c.primary, size: 12 } },
      xaxis: { ...xAxis(dark, display.axis), anchor: rows.length ? 'y2' : 'y', showspikes: true, spikemode: 'across', spikethickness: 1, spikecolor: c.axis, spikedash: 'solid' },
      yaxis: axis(dark, display.scale === 'sqrt' ? `√ ${unit}` : unit, {
        domain: [rows.length ? share + 0.02 : 0, 1], type: display.scale === 'log' ? 'log' : 'linear', uirevision: `${display.scale}${display.normalize}${display.mode}`, exponentformat: display.scale === 'log' ? 'power' : 'none', separatethousands: true,
      }),
      ...(rows.length ? { yaxis2: { domain: [0, share], visible: false, range: [-rows.length - 0.08, 0.02], fixedrange: true } } : {}),
    },
  };
}

export function rietveldFigure(r: RietveldResult, phases: { name: string; color: string }[], display: Params['display'], lambda: number, dark: boolean): Figure {
  const c = ink(dark);
  const convert = converter(display.axis, lambda);
  const x = r.x.map(convert);
  const scale = display.scale === 'sqrt' ? (v: number) => Math.sqrt(Math.max(0, v)) : (v: number) => v;
  const ticks = Math.max(0.05, 0.045 * r.phases.length);
  return {
    data: [
      { x, y: r.observed.map(scale), customdata: r.observed, type: 'scatter', mode: 'markers', name: 'Observed', marker: { color: resolveColor('0', dark), size: 4 }, hovertemplate: '%{customdata:.4~g}' },
      { x, y: r.calculated.map(scale), customdata: r.calculated, type: 'scatter', mode: 'lines', name: 'Calculated', line: { color: c.primary, width: 1.5 }, hovertemplate: '%{customdata:.4~g}' },
      { x, y: r.background.map(scale), type: 'scatter', mode: 'lines', name: 'Background', line: { color: c.secondary, width: 1.5, dash: 'dot' }, hoverinfo: 'skip' },
      { x, y: r.observed.map((v, i) => v - r.calculated[i]), type: 'scatter', mode: 'lines', name: 'Difference', yaxis: 'y3', line: { color: c.secondary, width: 1 }, hovertemplate: '%{y:.4~g}' },
      ...r.phases.map((p, k) => ({
        x: p.ticks.map((t) => convert(t.angle)), y: p.ticks.map(() => -k - 0.5), yaxis: 'y2', type: 'scatter', mode: 'markers', name: p.name,
        marker: { symbol: 'line-ns-open', size: 9, color: resolveColor(phases[k]?.color ?? 'grey', dark), line: { width: 1.5 } },
        text: p.ticks.map((t) => hklLabel({ h: t.hkl[0], k: t.hkl[1], l: t.hkl[2] })), hovertemplate: '(%{text})',
      })),
    ],
    layout: {
      ...baseLayout(dark),
      uirevision: display.axis,
      hovermode: 'x unified',
      legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', font: { color: c.primary, size: 12 } },
      xaxis: { ...xAxis(dark, display.axis), anchor: 'y3' },
      yaxis: axis(dark, display.scale === 'sqrt' ? '√ Intensity' : 'Intensity', { domain: [0.24 + ticks, 1], exponentformat: 'none', separatethousands: true, ...(display.scale === 'log' ? { type: 'log', exponentformat: 'power' } : {}) }),
      yaxis2: { domain: [0.2, 0.2 + ticks], visible: false, range: [-r.phases.length, 0], fixedrange: true },
      yaxis3: axis(dark, 'Obs − calc', { domain: [0, 0.18], nticks: 3, exponentformat: 'none', separatethousands: true, zeroline: true, zerolinecolor: c.axis }),
    },
  };
}
