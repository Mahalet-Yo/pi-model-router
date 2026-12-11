// The one interface every decision engine implements. An engine only advises: it names a model
// from the policy's list, an effort and a confidence. The policy (src/decide.ts) decides, and
// applies floors, step-up, step-down and no-switch rules after the engine has answered.
import type { Signals } from "../signals.ts";

export interface EngineInput {
  reason: string;
  task_excerpt: string;
  signals: Signals;
  current: string | null;
  /** Allowed models, cheapest tier first, with their tier and label. */
  models: { name: string; tier: number; label: string }[];
}

export interface Advice {
  engine: string;
  model: string;
  effort: string;
  confidence: number;
  rationale: string;
  latency_ms: number;
  cost_usd: number;
  error: string | null;
}

export interface Engine {
  name: string;
  advise(input: EngineInput, ctx?: any, signal?: AbortSignal): Promise<Advice>;
}
