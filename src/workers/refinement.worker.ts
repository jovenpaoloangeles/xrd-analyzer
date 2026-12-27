import { type RefinementInput, type RefinementResult, refine } from '../utils/rietveld';

export type RefinementReply = { ok: true; result: RefinementResult } | { ok: false; problem: string };

self.onmessage = (event: MessageEvent<RefinementInput>) => {
  let reply: RefinementReply;
  try {
    reply = { ok: true, result: refine(event.data) };
  } catch (error) {
    reply = { ok: false, problem: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
