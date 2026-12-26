import { cellConstraint, cellVolume, inverseD2, powderLines, reciprocalMetric } from './crystal';
import { levenbergMarquardt } from './lm';
import type { Cell, Peak, Radiation, Reflection, Structure } from './types';

const RAD = Math.PI / 180;

export interface Line {
  angle: number;
  relative: number;
  label?: string;
}

export interface MatchedLine {
  line: Line;
  peak: Peak | null;
  /** Peak minus line after the fitted offset, in degrees. */
  delta: number | null;
}

export interface MatchResult {
  /** 0–100. */
  score: number;
  /** Intensity-weighted share of the reference lines that were found. */
  found: number;
  /** Share of the sample's peak intensity that the reference accounts for. */
  explained: number;
  /** 2θ offset that aligns the reference best. */
  shift: number;
  lines: MatchedLine[];
}

/** Combine lines closer than the pattern could resolve, e.g. 333 with 511. */
export function mergeLines(lines: Line[], tolerance = 0.05): Line[] {
  const out: Line[] = [];
  for (const l of [...lines].sort((a, b) => a.angle - b.angle)) {
    const last = out[out.length - 1];
    if (last && l.angle - last.angle < tolerance) {
      const total = last.relative + l.relative;
      const label = last.label === l.label ? last.label : l.relative > last.relative ? l.label : last.label;
      out[out.length - 1] = { angle: (last.angle * last.relative + l.angle * l.relative) / (total || 1), relative: total, label };
    } else out.push({ ...l });
  }
  const top = Math.max(...out.map((l) => l.relative), 1e-12);
  return out.map((l) => ({ ...l, relative: (100 * l.relative) / top }));
}

/**
 * Compare measured peaks with reference lines. Missing strong lines, unexplained
 * peaks, disagreeing intensities and large offsets all lower the score.
 */
export function matchLines(peaks: Peak[], reference: Line[], range: [number, number], tolerance = 0.2, maxShift = 0.2): MatchResult | null {
  const margin = tolerance + maxShift;
  const lines = mergeLines(reference.filter((l) => l.angle > range[0] + margin && l.angle < range[1] - margin)).filter((l) => l.relative >= 2);
  if (!lines.length || !peaks.length) return null;
  const weight = (v: number) => Math.sqrt(v);
  const total = lines.reduce((s, l) => s + weight(l.relative), 0);
  const allPeaks = peaks.reduce((s, p) => s + weight(p.area), 0);

  const at = (shift: number): MatchResult => {
    const taken = new Set<Peak>();
    const matched: MatchedLine[] = lines.map((line) => ({ line, peak: null, delta: null }));
    // Strong lines choose first, and each peak serves one line.
    [...matched].sort((a, b) => b.line.relative - a.line.relative).forEach((m) => {
      let best: Peak | null = null;
      for (const p of peaks) {
        const e = Math.abs(p.angle - m.line.angle - shift);
        if (e <= tolerance && !taken.has(p) && (!best || e < Math.abs(best.angle - m.line.angle - shift))) best = p;
      }
      if (best) {
        taken.add(best);
        m.peak = best;
        m.delta = best.angle - m.line.angle - shift;
      }
    });
    const hits = matched.filter((m) => m.peak);
    let closeness = 0;
    let found = 0;
    for (const m of hits) {
      const w = weight(m.line.relative) / total;
      found += w;
      closeness += w * (1 - 0.7 * (Math.abs(m.delta!) / tolerance) ** 2);
    }
    const explained = hits.reduce((s, m) => s + weight(m.peak!.area), 0) / allPeaks;
    // Cosine similarity of √intensity, so texture hurts but does not veto.
    const a = matched.map((m) => weight(m.peak?.area ?? 0));
    const b = matched.map((m) => weight(m.line.relative));
    const dot = a.reduce((s, v, i) => s + v * b[i], 0);
    const cosine = dot / (Math.hypot(...a) * Math.hypot(...b) || 1);
    const score = 100 * closeness * cosine * (0.6 + 0.4 * explained) * (1 - 0.15 * (Math.abs(shift) / (maxShift || 1)));
    return { score: Math.max(0, score), found, explained, shift, lines: matched };
  };
  let best = at(0);
  for (let s = 0.02; s <= maxShift + 1e-9; s += 0.02)
    for (const t of [s, -s]) {
      const r = at(t);
      if (r.score > best.score) best = r;
    }
  return best;
}

export const hklLabel = (r: { h: number; k: number; l: number }) => {
  const wide = [r.h, r.k, r.l].some((v) => Math.abs(v) > 9);
  // Negative indices carry a bar over each digit.
  return [r.h, r.k, r.l].map((v) => (v < 0 ? String(-v).replace(/\d/g, '$&\u0305') : `${v}`)).join(wide ? ' ' : '');
};
export const toLines = (r: Reflection[]): Line[] => r.map((q) => ({ angle: q.angle, relative: q.relative, label: hklLabel(q) }));

/** Rank candidate structures against the measured peaks. */
export function searchPhases(peaks: Peak[], candidates: Structure[], radiation: Radiation, range: [number, number], tolerance?: number) {
  return candidates
    .flatMap((structure, index) => {
      const m = matchLines(peaks, toLines(powderLines(structure, radiation, Math.max(1, range[0]), range[1])), range, tolerance);
      return m ? [{ index, structure, match: m }] : [];
    })
    .sort((a, b) => b.match.score - a.match.score);
}

export interface CellFit {
  cell: Cell;
  errors: Partial<Record<keyof Cell, number>>;
  volume: number;
  offset: number;
  offsetError: number;
  /** Root-mean-square 2θ misfit in degrees. */
  rms: number;
  used: { hkl: string; observed: number; calculated: number }[];
}

/** Least-squares cell from peak positions, together with a sample-displacement (cos θ) or zero offset. */
export function refineCell(
  structure: Structure,
  peaks: Peak[],
  radiation: Radiation,
  range: [number, number],
  { offset = 'displacement', tolerance = 0.4 }: { offset?: 'none' | 'zero' | 'displacement'; tolerance?: number } = {}
): CellFit {
  const lambda = radiation.ka1;
  const { free, apply } = cellConstraint(structure);
  const reflections = powderLines(structure, radiation, Math.max(1, range[0]), range[1]);
  const lines = reflections.filter((r) => r.relative >= 1);
  const shift = matchLines(peaks, toLines(reflections), range, tolerance / 2, 0.3)?.shift ?? 0;
  const pairs = peaks.flatMap((p) => {
    const near = lines.filter((r) => Math.abs(r.angle + shift - p.angle) < tolerance);
    if (!near.length) return [];
    const strongest = near.reduce((a, b) => (b.relative > a.relative ? b : a));
    // Skip peaks that blend several comparable lines at different positions.
    if (near.some((r) => r.relative > 0.25 * strongest.relative && Math.abs(r.angle - strongest.angle) > 0.03)) return [];
    return [{ p, r: strongest }];
  });
  const extra = offset === 'none' ? 0 : 1;
  const need = free.length + extra;
  if (pairs.length < need) throw new Error(`${need} clearly indexed peaks are needed; ${pairs.length} were found.`);
  const position = (metric: number[], r: Reflection, z: number) => {
    const s = (lambda / 2) * Math.sqrt(inverseD2(metric, r.h, r.k, r.l));
    const angle = (2 * Math.asin(Math.min(1, s))) / RAD;
    return angle + (offset === 'displacement' ? z * Math.cos((angle / 2) * RAD) : z);
  };
  const start = [...free.map((k) => structure.cell[k]), ...(extra ? [shift] : [])];
  const fit = levenbergMarquardt(
    (v, out) => {
      const m = reciprocalMetric(apply(v));
      pairs.forEach(({ p, r }, i) => (out[i] = (p.angle - position(m, r, extra ? v[free.length] : 0)) / Math.max(p.angleError ?? 0.02, 0.003)));
    },
    pairs.length,
    start,
    { steps: start.map((_, i) => (i < free.length ? 1e-4 : 1e-3)), maxIterations: 100, tolerance: 1e-12 }
  );
  const cell = apply(fit.params);
  const m = reciprocalMetric(cell);
  const z = extra ? fit.params[free.length] : 0;
  const used = pairs.map(({ p, r }) => ({ hkl: hklLabel(r), observed: p.angle, calculated: position(m, r, z) }));
  return {
    cell,
    errors: Object.fromEntries(free.map((k, i) => [k, pairs.length > need ? fit.errors[i] : NaN])),
    volume: cellVolume(cell),
    offset: z,
    offsetError: extra ? fit.errors[free.length] : 0,
    rms: Math.sqrt(used.reduce((s, u) => s + (u.observed - u.calculated) ** 2, 0) / used.length),
    used,
  };
}

