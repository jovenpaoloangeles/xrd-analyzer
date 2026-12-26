import { analyze } from '../core/analyze';
import type { AnalysisInput } from '../core/analyze';
import { refine } from '../core/rietveld';
import type { RietveldInput } from '../core/rietveld';
import type { Params } from '../core/types';

export type Request = { id: number } & (
  | { kind: 'analyze'; input: AnalysisInput; params: Params }
  | { kind: 'refine'; input: RietveldInput }
);
export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string }
  | { id: number; progress: { stage: string; rwp: number } };

self.onmessage = (e: MessageEvent<Request>) => {
  const m = e.data;
  const post = (r: Response) => self.postMessage(r);
  try {
    const result =
      m.kind === 'analyze' ? analyze(m.input, m.params) : refine(m.input, (stage, rwp) => post({ id: m.id, progress: { stage, rwp } }));
    post({ id: m.id, ok: true, result });
  } catch (err) {
    // Always answer, so the interface never waits for a failed job.
    post({ id: m.id, ok: false, error: err instanceof Error ? err.message : 'The calculation failed.' });
  }
};
