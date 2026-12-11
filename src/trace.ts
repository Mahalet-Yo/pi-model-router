// JSONL trace writer. One file per Pi process: <TRP2_LOG_DIR>/trace-<session>.jsonl.
// Record types: plugin_loaded, price_check, decision, usage, compaction, subtask, receipt, routing_toggle.
// scripts/collect.py later joins each decision with its usage record and the task outcome.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export class Trace {
  readonly path: string | null;
  constructor(dir: string | undefined, sessionTag: string) {
    if (!dir) {
      this.path = null;
      return;
    }
    mkdirSync(dir, { recursive: true });
    this.path = join(dir, `trace-${sessionTag}.jsonl`);
  }
  write(type: string, data: Record<string, unknown>): void {
    if (!this.path) return;
    appendFileSync(this.path, JSON.stringify({ type, ts: new Date().toISOString(), ...data }) + "\n");
  }
}
