// Second routing level: sub-tasks handed to a fresh context (requirement 4).
//
// The parent model calls the `delegate` tool with a written spec. The plugin chooses the child's
// model by policy (a sub-task always starts with an empty cache, so the cheap model costs no cache
// rebuild), then runs a separate `pi -p --mode json --no-session --no-extensions` process whose
// only context is the spec: no parent history, no parent thinking, no router. The child's final
// answer comes back as the tool result, with the child's token usage attached so Pi and Harbor
// count it. This is the only place the plugin assembles context.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import type { Policy } from "./policy.ts";
import { allowedByTier } from "./policy.ts";

export interface SubtaskSpec {
  goal: string;
  known: string;
  files: string[];
  deliverable: string;
  needs_strong?: boolean;
}

export function buildSpec(s: SubtaskSpec, max: number): string {
  const parts = [
    "You are a sub-agent with a fresh context. You did not see the parent's conversation; everything you need is below.",
    `## Goal\n${s.goal}`,
    `## What the parent already knows\n${s.known || "(nothing beyond the goal)"}`,
    `## Relevant files\n${s.files.length ? s.files.map((f) => `- ${f}`).join("\n") : "(none named)"}`,
    `## Deliverable\n${s.deliverable}\nAnswer with the deliverable only. Do not edit files unless the goal says to.`,
  ];
  const spec = parts.join("\n\n");
  return spec.length > max ? spec.slice(0, max) + "\n[spec truncated by policy subtask.max_spec_chars]" : spec;
}

/** Policy for the sub-task level: default model, raised by a floor or by needs_strong, never lowered. */
export function chooseSubtaskModel(p: Policy, floorTier: number, needsStrong: boolean): { model: string; rule: string } {
  const byTier = allowedByTier(p);
  let model = p.subtask.default_model;
  let rule = "subtask:default_model";
  if (needsStrong && p.models[p.step_up.to].tier > p.models[model].tier) {
    model = p.step_up.to;
    rule = "subtask:needs_strong";
  }
  if (p.models[model].tier < floorTier) {
    model = byTier.find((n) => p.models[n].tier >= floorTier) ?? byTier[byTier.length - 1];
    rule = "subtask:floor";
  }
  return { model, rule };
}

export interface ChildResult {
  text: string;
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number; totalTokens: number; cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number } };
  calls: number;
  model: string | null;
  exit_code: number | null;
  error: string | null;
  duration_ms: number;
}

function piInvocation(args: string[]): { command: string; args: string[] } {
  const script = process.argv[1];
  if (script && existsSync(script)) return { command: process.execPath, args: [script, ...args] };
  const exe = basename(process.execPath).toLowerCase();
  if (!/^(node|bun)(\.exe)?$/.test(exe)) return { command: process.execPath, args };
  return { command: "pi", args };
}

export function runChild(modelArg: string, effort: string, spec: string, cwd: string, signal?: AbortSignal): Promise<ChildResult> {
  const t0 = Date.now();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  let text = "";
  let calls = 0;
  let model: string | null = null;
  let stderr = "";
  const inv = piInvocation(["--mode", "json", "-p", "--no-session", "--no-extensions", "--model", modelArg, "--thinking", effort, spec]);
  return new Promise((resolve) => {
    const proc = spawn(inv.command, inv.args, { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TRP2_LOG_DIR: "" } });
    let buf = "";
    const line = (l: string) => {
      if (!l.trim()) return;
      let ev: any;
      try {
        ev = JSON.parse(l);
      } catch {
        return;
      }
      if (ev.type !== "message_end" || ev.message?.role !== "assistant") return;
      const m = ev.message;
      calls++;
      model = `${m.provider}/${m.model}`;
      for (const k of ["input", "output", "cacheRead", "cacheWrite", "totalTokens"] as const) usage[k] += m.usage?.[k] ?? 0;
      for (const k of ["input", "output", "cacheRead", "cacheWrite", "total"] as const) usage.cost[k] += m.usage?.cost?.[k] ?? 0;
      const t = (m.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
      if (t.trim()) text = t;
    };
    proc.stdout.on("data", (d) => {
      const parts = (buf + d.toString()).split("\n");
      buf = parts.pop() ?? "";
      parts.forEach(line);
    });
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    const abort = () => proc.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    proc.on("close", (code) => {
      if (buf) line(buf);
      signal?.removeEventListener("abort", abort);
      resolve({ text, usage, calls, model, exit_code: code, error: code === 0 ? null : stderr.slice(-2000) || `exit ${code}`, duration_ms: Date.now() - t0 });
    });
    proc.on("error", (e) => resolve({ text, usage, calls, model, exit_code: null, error: String(e), duration_ms: Date.now() - t0 }));
  });
}

export const DELEGATE_PARAMETERS = {
  type: "object",
  properties: {
    goal: { type: "string", description: "What the sub-agent must find out or do, in one or two sentences." },
    known: { type: "string", description: "What you already know that the sub-agent needs: findings, hypotheses, constraints. It sees nothing else." },
    files: { type: "array", items: { type: "string" }, description: "Paths the sub-agent should start from." },
    deliverable: { type: "string", description: "Exactly what to return, e.g. 'the file and line where X is defined, with a 3-line summary'." },
    needs_strong: { type: "boolean", description: "Set true only if the sub-task needs careful reasoning." },
  },
  required: ["goal", "deliverable"],
  additionalProperties: false,
} as const;

export const DELEGATE_DESCRIPTION =
  "Hand a self-contained investigation to a sub-agent with a fresh, empty context (for example: find where a function is defined and how it is called; run the test suite and summarise the failures). " +
  "The sub-agent sees only what you write in goal, known and files, so include what it needs. It returns its answer as text. Use it for read-only investigation, not for the final code change.";
