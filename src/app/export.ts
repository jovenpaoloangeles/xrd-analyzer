import { activePeaks } from '../core/analyze';
import { formulaOf } from '../core/crystal';
import { williamsonHall } from '../core/microstructure';
import type { RietveldResult } from '../core/rietveld';
import type { Analysis, Dataset } from '../core/types';
import { csvCell, escapeHtml, withError } from './format';
import type { Project } from './state';

export function download(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const table = (head: string[], rows: (string | number | null | undefined)[][]) =>
  '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');

export const patternCsv = (items: { d: Dataset; a: Analysis }[]) =>
  table(
    ['Pattern', '2theta (deg)', 'Intensity (raw)', 'Smoothed', 'Background', 'Net', 'Peak fit'],
    items.flatMap(({ d, a }) => a.x.map((x, i) => [d.name, +x.toFixed(6), a.raw[i], a.smoothed[i], a.background[i], a.net[i], a.fit[i]]))
  );

export const peaksCsv = (items: { d: Dataset; a: Analysis }[]) =>
  table(
    ['Pattern', 'Included', '2theta (deg)', '2theta error', 'd (A)', 'Relative height (%)', 'Height', 'Height error', 'FWHM (deg)', 'FWHM error', 'eta', 'Area', 'Area error', 'Size (nm)', 'Size error', 'R2', 'Fitted'],
    items.flatMap(({ d, a }) => {
      const active = new Set(activePeaks(a.peaks, d.excluded));
      return a.peaks.map((p) => [
        d.name, active.has(p) ? 'yes' : 'no', p.angle, p.angleError, p.d, p.relative, p.height, p.heightError, p.fwhm, p.fwhmError,
        p.fitted ? p.eta : null, p.area, p.areaError, p.size, p.sizeError, p.r2, p.fitted ? 'yes' : 'no',
      ]);
    })
  );

export const rietveldCsv = (r: RietveldResult) =>
  table(['2theta (deg)', 'Observed', 'Calculated', 'Background', 'Difference'],
    r.x.map((x, i) => [x, r.observed[i], r.calculated[i], r.background[i], r.observed[i] - r.calculated[i]]));

const METHODS = { snip: 'SNIP', rolling: 'Rolling ball', sliding: 'Sliding minimum', spline: 'Spline through low points', polynomial: 'Polynomial with peak rejection' };

/** Self-contained HTML report listing the results together with every setting that produced them. */
export function reportHtml(p: Project, get: (id: string) => Analysis | null, chartSvg: string | null, r: RietveldResult | null, date = new Date()): string {
  const e = escapeHtml;
  const rows = (cells: string[][]) => cells.map((c) => `<tr>${c.map((v) => `<td>${e(v)}</td>`).join('')}</tr>`).join('');
  const head = (cells: string[]) => `<tr>${cells.map((v) => `<th>${e(v)}</th>`).join('')}</tr>`;
  const { background: b, smoothing: s, peaks: k, size: z, range } = p.params;
  const instrument = z.caglioti
    ? `Caglioti U = ${z.caglioti.u.toExponential(3)}, V = ${z.caglioti.v.toExponential(3)}, W = ${z.caglioti.w.toExponential(3)} (deg²)`
    : `constant FWHM ${z.instrumentFwhm}°`;
  const settings: string[][] = [
    ['2θ range', `${range.min ?? 'start'} to ${range.max ?? 'end'}`],
    ['Smoothing', s.enabled ? `Savitzky–Golay, ${s.window} points, order ${s.order} (display and net curve only)` : 'off'],
    ['Background', b.enabled ? `${METHODS[b.method]}, ${b.method === 'polynomial' ? `order ${b.order}` : `width ${b.width}°`}` : 'off'],
    ['Peak detection', `prominence ≥ ${k.snr} × noise, height ≥ ${k.minHeight} %, separation ≥ ${k.minDistance}°`],
    ['Peak model', `pseudo-Voigt with a local linear background${k.stripKa2 ? ', Kα2 modelled' : ''}`],
    ['Instrument', instrument],
    ['Size', `Scherrer, K = ${z.shapeFactor}, ${z.correction} width correction`],
  ];
  const patterns = p.datasets.map((d) => {
    const a = get(d.id);
    if (!a) return '';
    const peaks = activePeaks(a.peaks, d.excluded);
    const wh = williamsonHall(peaks, d.radiation.ka1, z);
    return `<h2>${e(d.name)}</h2><p>${e(d.role)} · ${e(d.radiation.name)}, λ = ${d.radiation.ka1} Å · 2θ offset ${d.shift}° · ${peaks.length} peaks${
      d.excluded.length ? ` (${a.peaks.length - peaks.length} excluded)` : ''}${a.crystallinity === null ? '' : ` · crystallinity ≈ ${a.crystallinity.toFixed(0)} %`}</p>
<table>${head(['2θ (°)', 'd (Å)', 'I (%)', 'Height', 'FWHM (°)', 'η', 'Area', 'Size (nm)', 'R²'])}${rows(peaks.map((q) => [
      withError(q.angle, q.angleError), q.d.toFixed(4), q.relative.toFixed(1), withError(q.height, q.heightError, 0), withError(q.fwhm, q.fwhmError),
      q.fitted ? q.eta.toFixed(2) : 'estimate', withError(q.area, q.areaError, 1), withError(q.size, q.sizeError, 1), q.r2?.toFixed(3) ?? '–']))}</table>
${wh ? `<p>Williamson–Hall over the peaks listed: size ${wh.size ? `${withError(wh.size, wh.sizeError, 1)} nm` : 'not resolved'}, strain ${withError(wh.strain * 1e3, wh.strainError * 1e3, 2)} × 10⁻³, R² = ${wh.r2.toFixed(3)}.</p>` : ''}`;
  });
  const phases = p.phases.length
    ? `<h2>Phases</h2><table>${head(['Phase', 'Formula', 'Space group', 'a, b, c (Å)', 'α, β, γ (°)'])}${rows(p.phases.map(({ structure: q }) => [
        q.name, q.formula ?? formulaOf(q), q.spaceGroup, [q.cell.a, q.cell.b, q.cell.c].map((v) => v.toFixed(4)).join(', '), [q.cell.alpha, q.cell.beta, q.cell.gamma].map((v) => +v.toFixed(3)).join(', ')]))}</table>`
    : '';
  const rietveld = r
    ? `<h2>Rietveld refinement</h2><p>Rwp ${(100 * r.rwp).toFixed(2)} %, Rexp ${(100 * r.rexp).toFixed(2)} %, GoF ${r.gof.toFixed(2)}, Rp ${(100 * r.rp).toFixed(2)} %; ${r.parameters} parameters; offset ${withError(r.offset, r.offsetError)}°${r.converged ? '' : '; NOT converged'}.</p>
<table>${head(['Phase', 'wt %', 'a (Å)', 'b (Å)', 'c (Å)', 'Texture', 'R(Bragg)'])}${rows(r.phases.map((q) => [
        q.name, withError(q.weight, q.weightError, 1), withError(q.cell.a, q.cellErrors.a, 4), withError(q.cell.b, q.cellErrors.b, 4), withError(q.cell.c, q.cellErrors.c, 4), q.texture === null ? 'none' : withError(q.texture, q.textureError), `${(100 * q.rBragg).toFixed(1)} %`]))}</table>
${r.warnings.map((w) => `<p>⚠ ${e(w)}</p>`).join('')}`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>XRD report</title><style>
body{font:14px/1.5 "Geist",system-ui,sans-serif;color:#1f1f1f;max-width:960px;margin:40px auto;padding:0 24px}
h1,h2{font-weight:500;letter-spacing:-.02em}h2{margin-top:32px;border-top:1px solid #e3e3e3;padding-top:20px}
table{border-collapse:collapse;width:100%;font-size:12px;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #e3e3e3}
th{font:500 11px ui-monospace,monospace;color:#6b6b6b}svg,img{max-width:100%;height:auto}@media print{tr{break-inside:avoid}}
</style></head><body><h1>XRD report</h1><p>Generated ${e(date.toLocaleString())} with XRD Analyzer. Numbers in parentheses are standard uncertainties of the fit in the last digit.</p>
${chartSvg ? `<img alt="Diffraction pattern" src="${e(chartSvg)}">` : ''}<h2>Settings</h2><table>${rows(settings)}</table>${patterns.join('')}${phases}${rietveld}</body></html>`;
}
