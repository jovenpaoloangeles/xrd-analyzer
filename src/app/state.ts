import { defaultParams } from '../core/analyze';
import { RADIATIONS } from '../core/radiation';
import type { Dataset, Params, Pattern, Phase, Role, Structure } from '../core/types';
import { nextColor } from './colors';

export interface Project {
  datasets: Dataset[];
  phases: Phase[];
  params: Params;
  activeId: string | null;
}

export interface History {
  past: Project[];
  present: Project;
  future: Project[];
  /** Quick edits of the same control merge into one undo step. */
  last: { key: string; time: number } | null;
}

export type Action =
  | { type: 'addPatterns'; patterns: Pattern[]; role: Role }
  | { type: 'updateDataset'; id: string; change: Partial<Dataset> }
  | { type: 'removeDataset'; id: string }
  | { type: 'select'; id: string }
  | { type: 'togglePeak'; id: string; angle: number }
  | { type: 'addPhases'; structures: Structure[] }
  | { type: 'updatePhase'; id: string; change: Partial<Phase> }
  | { type: 'removePhase'; id: string }
  | { type: 'params'; section: keyof Params; change: Partial<Params[keyof Params]> }
  | { type: 'resetParams' }
  | { type: 'load'; project: Project }
  | { type: 'clear' }
  | { type: 'undo' }
  | { type: 'redo' };

export const emptyProject: Project = { datasets: [], phases: [], params: defaultParams, activeId: null };
export const initialHistory: History = { past: [], present: emptyProject, future: [], last: null };

let counter = 0;
const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

function apply(s: Project, a: Action): Project {
  switch (a.type) {
    case 'addPatterns': {
      const datasets = [...s.datasets];
      let active = s.activeId;
      for (const p of a.patterns) {
        const id = newId();
        datasets.push({
          ...p, id, role: a.role, visible: true, shift: 0, excluded: [],
          radiation: p.radiation ?? RADIATIONS[0],
          color: nextColor([...datasets, ...s.phases]),
        });
        if (a.role === 'sample' || !active) active = id;
      }
      return { ...s, datasets, activeId: active };
    }
    case 'updateDataset':
      return { ...s, datasets: s.datasets.map((d) => (d.id === a.id ? { ...d, ...a.change } : d)) };
    case 'removeDataset': {
      const datasets = s.datasets.filter((d) => d.id !== a.id);
      const activeId = s.activeId === a.id ? (datasets.find((d) => d.role === 'sample') ?? datasets[0])?.id ?? null : s.activeId;
      return { ...s, datasets, activeId };
    }
    case 'select':
      return { ...s, activeId: a.id };
    case 'togglePeak':
      return {
        ...s,
        datasets: s.datasets.map((d) => {
          if (d.id !== a.id) return d;
          const rest = d.excluded.filter((v) => Math.abs(v - a.angle) >= 0.05);
          return { ...d, excluded: rest.length < d.excluded.length ? rest : [...rest, a.angle] };
        }),
      };
    case 'addPhases': {
      const phases = [...s.phases];
      for (const structure of a.structures) phases.push({ id: newId(), structure, visible: true, color: nextColor([...s.datasets, ...phases]) });
      return { ...s, phases };
    }
    case 'updatePhase':
      return { ...s, phases: s.phases.map((p) => (p.id === a.id ? { ...p, ...a.change } : p)) };
    case 'removePhase':
      return { ...s, phases: s.phases.filter((p) => p.id !== a.id) };
    case 'params':
      return { ...s, params: { ...s.params, [a.section]: { ...s.params[a.section], ...a.change } } };
    case 'resetParams':
      return { ...s, params: defaultParams };
    case 'load':
      return a.project;
    case 'clear':
      return { ...emptyProject, params: s.params };
    default:
      return s;
  }
}

const LIMIT = 60;

export function reducer(h: History, a: Action): History {
  if (a.type === 'undo') {
    const previous = h.past[h.past.length - 1];
    return previous ? { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future], last: null } : h;
  }
  if (a.type === 'redo') {
    const next = h.future[0];
    return next ? { past: [...h.past, h.present], present: next, future: h.future.slice(1), last: null } : h;
  }
  const present = apply(h.present, a);
  if (a.type === 'select') return { ...h, present };
  const target = 'id' in a ? a.id : '';
  const key = `${a.type}:${target}:${a.type === 'params' ? a.section : ''}:${'change' in a ? Object.keys(a.change).join() : ''}`;
  const time = Date.now();
  const merge = 'change' in a && h.last?.key === key && time - h.last.time < 800;
  return { past: merge ? h.past : [...h.past, h.present].slice(-LIMIT), present, future: [], last: { key, time } };
}
