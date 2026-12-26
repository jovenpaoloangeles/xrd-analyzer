import { defaultParams } from '../core/analyze';
import { parseOp } from '../core/symmetry';
import { RADIATIONS } from '../core/radiation';
import elements from '../core/data/elements.json';
import type { Dataset, Params, Phase } from '../core/types';
import type { Project } from './state';

const FORMAT = 'xrd-analyzer-project';

export const serialize = (p: Project) => JSON.stringify({ format: FORMAT, version: 1, project: p });

const numeric = (a: unknown): a is number[] => Array.isArray(a) && a.every((v) => typeof v === 'number' && Number.isFinite(v));
type Loose = Record<string, unknown>;

/** Take saved values only where they have the expected kind; everything else keeps its default. */
function merge<T extends object>(base: T, saved: unknown): T {
  const out = { ...base } as Loose;
  const s = (saved && typeof saved === 'object' ? saved : {}) as Loose;
  for (const [k, v] of Object.entries(base)) {
    if (!(k in s)) continue;
    if (v !== null && typeof v === 'object') out[k] = merge(v, s[k]);
    else if (v === null ? s[k] === null || typeof s[k] === 'number' || k === 'caglioti' : typeof v === typeof s[k]) out[k] = s[k];
  }
  return out as T;
}

const oneOf = <T extends string>(v: T, allowed: T[], fallback: T) => (allowed.includes(v) ? v : fallback);

function cleanParams(saved: unknown): Params {
  const p = merge(defaultParams, saved);
  const c = p.size.caglioti as unknown as Loose | null;
  p.size.caglioti = c && ['u', 'v', 'w'].every((k) => Number.isFinite(c[k])) ? (p.size.caglioti as Params['size']['caglioti']) : null;
  p.size.correction = oneOf(p.size.correction, ['gaussian', 'lorentzian', 'mixed'], 'mixed');
  p.background.method = oneOf(p.background.method, ['snip', 'rolling', 'sliding', 'spline', 'polynomial'], 'snip');
  p.display.axis = oneOf(p.display.axis, ['2theta', 'd', 'q'], '2theta');
  p.display.scale = oneOf(p.display.scale, ['linear', 'sqrt', 'log'], 'linear');
  p.display.normalize = oneOf(p.display.normalize, ['none', 'max', 'area'], 'none');
  p.display.mode = oneOf(p.display.mode, ['overlay', 'waterfall'], 'overlay');
  return p;
}

/** Read a project file, rejecting anything the app could not work with. */
export function deserialize(text: string): Project {
  let data: { format?: string; version?: number; project?: Loose };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not a project file.');
  }
  if (data?.format !== FORMAT || !data.project) throw new Error('This is not an XRD Analyzer project file.');
  if (data.version !== 1) throw new Error('This project was saved by a newer version of XRD Analyzer.');
  const raw = data.project;
  const datasets = ((raw.datasets ?? []) as Dataset[]).map((d, i): Dataset => {
    if (!numeric(d?.x) || !numeric(d.y) || d.x.length !== d.y.length) throw new Error('A pattern in this project is damaged.');
    const r = d.radiation;
    const validR = r && r.ka1 > 0 && r.ka1 < 10;
    return {
      x: d.x, y: d.y,
      id: String(d.id ?? `p${i}`), name: String(d.name ?? `Pattern ${i + 1}`), color: String(d.color ?? i),
      role: d.role === 'reference' ? 'reference' : 'sample', visible: d.visible !== false,
      shift: Number.isFinite(d.shift) ? d.shift : 0, excluded: numeric(d.excluded) ? d.excluded : [],
      radiation: validR
        ? { name: String(r.name), ka1: r.ka1, ...(Number(r.ka2) > 0 ? { ka2: Number(r.ka2), ratio: Number(r.ratio) || 0.5 } : {}), ...(r.anode ? { anode: String(r.anode) } : {}) }
        : RADIATIONS[0],
      notes: Array.isArray(d.notes) ? d.notes.map(String) : undefined,
    };
  });
  const phases = ((raw.phases ?? []) as Phase[]).map((p, i): Phase => {
    const s = p?.structure;
    const ok = s && Object.values(s.cell ?? {}).filter((v) => Number.isFinite(v) && v > 0).length === 6 &&
      Array.isArray(s.ops) && s.ops.length > 0 && Array.isArray(s.atoms) &&
      s.atoms.every((a) => a.symbol in elements && [a.x, a.y, a.z, a.occupancy].every(Number.isFinite));
    if (!ok) throw new Error('A phase in this project is damaged.');
    s.ops.forEach((o) => parseOp(String(o)));
    return {
      id: String(p.id ?? `s${i}`), color: String(p.color ?? i), visible: p.visible !== false,
      structure: { ...s, name: String(s.name), spaceGroup: String(s.spaceGroup), number: Number(s.number) || 1, warnings: (s.warnings ?? []).map(String) },
    };
  });
  const activeId = datasets.some((d) => d.id === raw.activeId) ? (raw.activeId as string) : datasets[0]?.id ?? null;
  return { datasets, phases, params: cleanParams(raw.params), activeId };
}

/** One autosaved project in IndexedDB. Storage may be unavailable, which only disables autosave. */
function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('xrd-analyzer', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('projects');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('projects', mode);
      const req = run(tx.objectStore('projects'));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
export const autosave = (p: Project) => store('readwrite', (s) => s.put(serialize(p), 'last')).catch(() => undefined);
export const loadAutosave = async (): Promise<Project | null> => {
  try {
    const text = await store<unknown>('readonly', (s) => s.get('last'));
    const project = typeof text === 'string' ? deserialize(text) : null;
    return project?.datasets.length ? project : null;
  } catch {
    return null;
  }
};
