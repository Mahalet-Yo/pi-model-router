// Jev engine: asks the hosted Jev decision model (cloudflare-workers-ai/typesafe/jev) which tier
// the next step needs. Jev sees a compact JSON state, not the conversation. It is called only when
// that state changes; otherwise the last answer is reused. If Jev fails, the rule engine answers
// and the error is recorded, so a Jev outage never stops a run.
import type { Advice, Engine, EngineInput } from "./types.ts";
import { rulesEngine } from "./rules.ts";

const PROVIDER = "cloudflare-workers-ai";
const JEV_ID = "typesafe/jev";

function fingerprint(i: EngineInput): string {
  const s = i.signals;
  return JSON.stringify([i.reason === "user", s.failed_command, s.failing_tests, s.repeated_edit, s.no_progress, s.has_edited, Math.min(s.calls_since_edit, 10), i.current]);
}

export function makeJevEngine(): Engine {
  let lastKey = "";
  let lastAdvice: Advice | null = null;
  return {
    name: "jev",
    async advise(input: EngineInput, ctx?: any, signal?: AbortSignal): Promise<Advice> {
      const key = fingerprint(input);
      if (lastAdvice && key === lastKey) return { ...lastAdvice, latency_ms: 0, cost_usd: 0, rationale: `${lastAdvice.rationale} (reused: state unchanged)` };
      const t0 = Date.now();
      const cheapest = input.models[0];
      const strongest = input.models[input.models.length - 1];
      try {
        const jev = ctx?.modelRegistry?.findOfType?.("classifier", PROVIDER, JEV_ID);
        if (!jev) throw new Error(`${PROVIDER}/${JEV_ID} not available`);
        const s = input.signals;
        const result = await ctx.modelRegistry.classify(
          jev,
          {
            state: {
              task: input.task_excerpt.slice(0, 6000),
              step: s.calls,
              phase: s.has_edited ? "editing code" : "exploring the repository",
              last_command_failed: s.failed_command,
              tests_failing: s.failing_tests,
              same_file_edited_repeatedly: s.repeated_edit,
              calls_since_last_edit: s.calls_since_edit,
              recent_tool_errors: s.errors_in_recent,
            },
            questions: {
              tier: {
                type: "choice",
                instructions: "Which model should do the next step of this coding-agent session in `state`?",
                criteria: {
                  cheap: "Routine work: reading files, searching, running commands that work, small obvious edits",
                  strong: "Hard work: diagnosing failures, subtle or cross-cutting changes, repeated failed attempts",
                },
              },
            },
          },
          { signal },
        );
        if (result.stopReason !== "stop") throw new Error(`jev stopReason ${result.stopReason}`);
        const ans = result.answers?.tier;
        const pStrong = ans?.probabilities?.strong ?? 0;
        const model = pStrong >= 0.5 ? strongest.name : cheapest.name;
        const advice: Advice = {
          engine: "jev",
          model,
          effort: pStrong >= 0.8 ? "high" : "medium",
          confidence: model === strongest.name ? pStrong : 1 - pStrong,
          rationale: `Jev P(strong) = ${pStrong.toFixed(2)}`,
          latency_ms: Date.now() - t0,
          cost_usd: result.usage?.cost?.total ?? 0,
          error: null,
        };
        lastKey = key;
        lastAdvice = advice;
        return advice;
      } catch (e: any) {
        const fallback = await rulesEngine.advise(input);
        return { ...fallback, engine: "jev(fallback:rules)", latency_ms: Date.now() - t0, error: String(e?.message ?? e) };
      }
    },
  };
}
