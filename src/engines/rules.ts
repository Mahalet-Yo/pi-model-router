// Rule engine: uses no LLM. Reads only features of the session (src/signals.ts).
//   trouble in the run (failed command, failing tests, repeated edits, no progress) -> strong
//   the first code edit has just been made                                          -> strong
//   a very long task description                                                    -> strong
//   otherwise (reading, searching, running things that work)                        -> cheap
import type { Advice, Engine, EngineInput } from "./types.ts";

const LONG_TASK_CHARS = 6000;

export const rulesEngine: Engine = {
  name: "rules",
  async advise(input: EngineInput): Promise<Advice> {
    const t0 = Date.now();
    const s = input.signals;
    const cheapest = input.models[0];
    const strongest = input.models[input.models.length - 1];
    const trouble = [
      s.failed_command && "a command failed",
      s.failing_tests && "tests are failing",
      s.repeated_edit && `the same file was edited ${s.most_edited?.count} times`,
      s.no_progress && `${s.calls_since_edit} calls without an edit`,
    ].filter(Boolean) as string[];

    let model = cheapest.name;
    let confidence = 0.7;
    let effort = "medium";
    let rationale = "exploring: reading and searching, nothing failing";
    if (trouble.length > 0) {
      model = strongest.name;
      confidence = Math.min(0.95, 0.75 + 0.1 * trouble.length);
      effort = "high";
      rationale = `trouble: ${trouble.join(", ")}`;
    } else if (s.has_edited && s.calls_since_edit <= 1) {
      model = strongest.name;
      confidence = 0.8;
      rationale = "a code edit was just made";
    } else if (s.task_chars > LONG_TASK_CHARS && s.calls <= 1) {
      model = strongest.name;
      confidence = 0.65;
      rationale = `long task description (${s.task_chars} chars)`;
    }
    return { engine: "rules", model, effort, confidence, rationale, latency_ms: Date.now() - t0, cost_usd: 0, error: null };
  },
};
