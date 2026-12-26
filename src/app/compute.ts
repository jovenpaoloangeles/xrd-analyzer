import { useEffect, useRef, useState } from 'react';
import type { RietveldInput, RietveldResult } from '../core/rietveld';
import type { Analysis, Dataset, Params } from '../core/types';
import type { Request, Response } from './compute.worker';

const spawn = () => new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module' });

let shared: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function analysisWorker(): Worker {
  if (shared) return shared;
  shared = spawn();
  shared.onmessage = (e: MessageEvent<Response>) => {
    const m = e.data;
    const w = waiting.get(m.id);
    if (!w || 'progress' in m) return;
    waiting.delete(m.id);
    if (m.ok) w.resolve(m.result);
    else w.reject(new Error(m.error));
  };
  shared.onerror = () => {
    waiting.forEach((w) => w.reject(new Error('The calculation stopped unexpectedly.')));
    waiting.clear();
    shared?.terminate();
    shared = null;
  };
  return shared;
}

function requestAnalysis(d: Dataset, params: Params): Promise<Analysis> {
  const id = nextId++;
  const message: Request = { id, kind: 'analyze', params, input: { x: d.x, y: d.y, radiation: d.radiation, shift: d.shift } };
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    analysisWorker().postMessage(message);
  });
}

type Entry = { keys: unknown[]; result?: Analysis; error?: string };

/** Analyses for every pattern, recomputed only when something they depend on changes. */
export function useAnalyses(datasets: Dataset[], params: Params) {
  const cache = useRef(new Map<string, Entry>());
  const [, refresh] = useState(0);
  const { range, smoothing, background, peaks, size } = params;
  useEffect(() => {
    // Wait for typing to pause before starting new work.
    const timer = setTimeout(() => {
      const map = cache.current;
      for (const id of [...map.keys()]) if (!datasets.some((d) => d.id === id)) map.delete(id);
      for (const d of datasets) {
        const keys = [d.x, d.y, d.radiation, d.shift, range, smoothing, background, peaks, size];
        const old = map.get(d.id);
        if (old && old.keys.every((k, i) => k === keys[i])) continue;
        const entry: Entry = { keys, result: old?.result };
        map.set(d.id, entry);
        const finish = (change: Partial<Entry>) => {
          if (map.get(d.id) !== entry) return; // superseded
          Object.assign(entry, change);
          entry.keys = keys;
          pending.current.delete(d.id);
          refresh((n) => n + 1);
        };
        pending.current.add(d.id);
        requestAnalysis(d, params).then(
          (result) => finish({ result, error: undefined }),
          (e: Error) => finish({ result: undefined, error: e.message })
        );
      }
      refresh((n) => n + 1);
    }, 60);
    return () => clearTimeout(timer);
    // Display settings do not affect the analysis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasets, range, smoothing, background, peaks, size]);
  const pending = useRef(new Set<string>());
  return {
    get: (id: string | null) => (id ? cache.current.get(id)?.result ?? null : null),
    error: (id: string | null) => (id ? cache.current.get(id)?.error ?? null : null),
    busy: datasets.some((d) => pending.current.has(d.id)),
  };
}

/** Start a refinement in its own worker so that it can be cancelled. */
export function startRefinement(input: RietveldInput, onProgress: (stage: string, rwp: number) => void) {
  const worker = spawn();
  const promise = new Promise<RietveldResult>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Response>) => {
      const m = e.data;
      if ('progress' in m) return onProgress(m.progress.stage, m.progress.rwp);
      worker.terminate();
      if (m.ok) resolve(m.result as RietveldResult);
      else reject(new Error(m.error));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('The refinement stopped unexpectedly.'));
    };
  });
  const message: Request = { id: 0, kind: 'refine', input };
  worker.postMessage(message);
  return { promise, cancel: () => worker.terminate() };
}
