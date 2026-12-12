import { test } from "node:test";
import assert from "node:assert/strict";
import { extractSignals, activeSignals } from "../src/signals.ts";
import { buildReceipt } from "../src/receipt.ts";
import { explainDecision } from "../src/explain.ts";
import { rulesEngine } from "../src/engines/rules.ts";
import { buildSpec, chooseSubtaskModel } from "../src/subtask.ts";
import { policy, prices, user, assistant, result } from "./helpers.ts";

const C = "cloudflare-workers-ai/@cf/openai/gpt-oss-20b";
const G = "google/gemini-3.8-flash";

test("failing tests are detected from pytest output", () => {
  const a = assistant(C, [{ name: "bash", args: { command: "python -m pytest tests/test_x.py" } }]);
  const s = extractSignals([user("x"), a, result(a, "=== 2 failed, 3 passed ===", true)], policy);
  assert.equal(s.failing_tests, true);
  assert.equal(s.failed_command, true);
  assert.deepEqual(activeSignals(s, policy), ["failed_command", "failing_tests"]);
});

test("repeated edits of one file are detected", () => {
  const msgs: any[] = [user("x")];
  for (let i = 0; i < 3; i++) {
    const a = assistant(C, [{ name: "edit", args: { path: "src/a.py" } }]);
    msgs.push(a, result(a, "ok"));
  }
  const s = extractSignals(msgs, policy);
  assert.equal(s.repeated_edit, true);
  assert.equal(s.most_edited!.path, "src/a.py");
});

test("no progress after many calls without an edit", () => {
  const msgs: any[] = [user("x")];
  for (let i = 0; i < policy.step_up.no_progress_calls; i++) {
    const a = assistant(C, [{ name: "read", args: { path: `f${i}.py` } }]);
    msgs.push(a, result(a, "text"));
  }
  assert.equal(extractSignals(msgs, policy).no_progress, true);
});

test("prompt estimate starts from the last reported prompt", () => {
  const a = assistant(G, [{ name: "read", args: { path: "a.py" } }], { input: 500, output: 100, cacheRead: 9500, cacheWrite: 0, totalTokens: 10100, cost: { total: 0 } });
  const s = extractSignals([user("x"), a, result(a, "x".repeat(4000))], policy);
  assert.equal(s.prompt_tokens_est, 10000 + 100 + 1000);
});

test("thinking blocks are counted per model (what a switch drops)", () => {
  const a: any = assistant(G);
  a.content.push({ type: "thinking", thinking: "..." });
  assert.equal(extractSignals([user("x"), a], policy).thinking_blocks[G], 1);
});

test("rule engine: calm exploration -> cheap, trouble -> strong", async () => {
  const models = [{ name: "cheap", tier: 1, label: "c" }, { name: "strong", tier: 2, label: "s" }];
  const calm = extractSignals([user("x")], policy);
  assert.equal((await rulesEngine.advise({ reason: "user", task_excerpt: "x", signals: calm, current: null, models })).model, "cheap");
  const a = assistant(C, [{ name: "bash", args: { command: "make" } }]);
  const bad = extractSignals([user("x"), a, result(a, "error", true)], policy);
  const adv = await rulesEngine.advise({ reason: "continuation", task_excerpt: "x", signals: bad, current: "cheap", models });
  assert.equal(adv.model, "strong");
  assert.equal(adv.effort, "high");
});

test("receipt: cache hit rate, split and a labelled pinned estimate", () => {
  const calls = [
    { model: C, input: 10000, output: 500, cacheRead: 0, cacheWrite: 0, cost_usd: 0.00215, started_at: 0, latency_ms: 1000 },
    { model: G, input: 2000, output: 500, cacheRead: 10000, cacheWrite: 0, cost_usd: 0.004125, started_at: 10_000, latency_ms: 3000 },
  ];
  const r = buildReceipt(calls, 1, (k) => prices.models[k], G, 300, []);
  assert.equal(r.calls, 2);
  assert.ok(Math.abs(r.cache_hit_rate - 10000 / 22000) < 1e-12);
  assert.match(r.pinned_estimate.label, /ESTIMATE/);
  // pinned: call1 cold 10000*0.75 + 500*3.75 ; call2 warm 10000*0.075 + 2000*0.75 + 500*3.75
  assert.ok(Math.abs(r.pinned_estimate.cost_usd - (7500 + 1875 + 750 + 1500 + 1875) / 1e6) < 1e-12);
  assert.equal(r.median_latency_ms, 2000);
});

test("explanation names the model, the rule and both estimates", () => {
  const text = explainDecision(
    {
      seq: 7, level: "call", reason: "continuation", switched: true, rule: "step_up:failing_tests",
      from: { model: C }, to: { model: G, effort: "high" },
      estimate: { horizon: 5, stay: { model: C, usd: 0.002, cache: "cold" }, switch: { model: G, usd: 0.008, cache: "cold" }, stay_over_horizon_usd: 0.01, switch_over_horizon_usd: 0.02 },
      lost: { thinking_blocks: 0, cache_prefix_tokens: 0 },
    },
    { [C]: "gpt-oss-20b", [G]: "Gemini 3.8 Flash" },
  );
  assert.match(text, /switched from gpt-oss-20b to Gemini 3.8 Flash/);
  assert.match(text, /tests are failing/);
  assert.match(text, /\$0\.00200/);
});

test("sub-task: spec carries goal, knowledge, files and deliverable; default cheap, floor raises it", () => {
  const spec = buildSpec({ goal: "Find X", known: "Y is broken", files: ["a.py"], deliverable: "file and line" }, 6000);
  for (const part of ["Find X", "Y is broken", "a.py", "file and line", "fresh context"]) assert.ok(spec.includes(part));
  assert.equal(chooseSubtaskModel(policy, 0, false).model, "cheap");
  assert.equal(chooseSubtaskModel(policy, 2, false).model, "strong");
  assert.equal(chooseSubtaskModel(policy, 0, true).model, "strong");
});

test("pinned estimate: calls that ran on the pinned model count at their measured cost", () => {
  const N = "nvidia/nvidia/nemotron-3-ultra-550b-a55b";
  const t = Date.now();
  const calls = [
    { model: N, input: 3000, output: 100, cacheRead: 0, cacheWrite: 0, cost_usd: 0, cost_basis_usd: 0.002, started_at: t, latency_ms: 1000 },
    { model: N, input: 500, output: 100, cacheRead: 4384, cacheWrite: 0, cost_usd: 0, cost_basis_usd: 0.001, started_at: t + 5000, latency_ms: 1000 },
  ];
  const r = buildReceipt(calls, 0, (k) => prices.models[k], N, { lifetime_seconds: 300, block_tokens: 4384 }, []);
  assert.ok(Math.abs(r.pinned_estimate.cost_usd - 0.003) < 1e-12);
});
