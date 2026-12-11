// trp2 routing plugin for Pi 1.8.0 (@earendil-works/pi-coding-agent).
//
// Registers the virtual model `trp2/adaptive`. Before every LLM call Pi asks route(); the plugin
// reads signals from the session, asks the decision engine (rules or Jev), lets the policy decide,
// prices the switch, writes a decision record, and returns the physical model. After the call it
// records the usage the provider reported. It never edits the request: Pi's own context building
// and compaction are left alone (no before_provider_request, no context handlers).
//
// Settings (environment): TRP2_ENGINE=rules|jev, TRP2_ROUTING=on|off, TRP2_LOG_DIR=<dir>,
// TRP2_POLICY=<file>, TRP2_PRICES=<file>.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy, allowedByTier, modelKey } from "../../src/policy.ts";
import { loadPrices, comparePrices, ratesFor, decisionRates } from "../../src/prices.ts";
import { extractSignals, matchedFloors, taskText } from "../../src/signals.ts";
import { decide, initialState, type RouterState } from "../../src/decide.ts";
import { rulesEngine } from "../../src/engines/rules.ts";
import { makeJevEngine } from "../../src/engines/jev.ts";
import type { Engine } from "../../src/engines/types.ts";
import { costOfUsage, type CacheView } from "../../src/economics.ts";
import { Trace } from "../../src/trace.ts";
import { buildReceipt, receiptText, median, type CallRecord } from "../../src/receipt.ts";
import { explainRecent } from "../../src/explain.ts";
import { buildSpec, chooseSubtaskModel, runChild, DELEGATE_DESCRIPTION, DELEGATE_PARAMETERS } from "../../src/subtask.ts";

export const PLUGIN_VERSION = "1.0.0";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export default function trp2(pi: ExtensionAPI) {
  const policy = loadPolicy(process.env.TRP2_POLICY || join(ROOT, "policy/policy.json"));
  const prices = loadPrices(process.env.TRP2_PRICES || join(ROOT, "prices/prices.json"));
  const engine: Engine = process.env.TRP2_ENGINE === "jev" ? makeJevEngine() : rulesEngine;
  let routingOn = process.env.TRP2_ROUTING !== "off";
  const tag = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`;
  const logDir = process.env.TRP2_LOG_DIR || undefined;
  const trace = new Trace(logDir, tag);

  const names = Object.keys(policy.models);
  const keyOf = (n: string) => modelKey(policy.models[n]);
  const nameOfKey = (k: string) => names.find((n) => keyOf(n) === k) ?? null;
  const labels: Record<string, string> = Object.fromEntries(names.map((n) => [keyOf(n), policy.models[n].label]));
  const pinnedKey = keyOf(policy.pinned_model);

  const decisions: any[] = [];
  const calls: CallRecord[] = [];
  const subtasks: { cost_usd: number }[] = [];
  const latencies: Record<string, number[]> = {};
  const compactions: number[] = [];
  let pending: { seq: number; model: string; started: number; estimate_usd: number } | null = null;
  let spent = 0;
  let switches = 0;
  let priceChecked = false;

  trace.write("plugin_loaded", {
    plugin: "trp2-router",
    plugin_version: PLUGIN_VERSION,
    policy_version: policy.version,
    engine: engine.name,
    routing: routingOn ? "on" : "off",
    prices_checked_on: (prices as any).checked_on,
    pid: process.pid,
    cwd: process.cwd(),
    harbor: !!process.env.TRP2_LOG_DIR,
  });

  function cacheViews(messages: readonly any[]): Record<string, CacheView> {
    const out: Record<string, CacheView> = {};
    for (const n of names) {
      const spec = policy.models[n];
      const last = [...messages].reverse().find((m) => m.role === "assistant" && m.provider === spec.provider && m.model === spec.id && m.usage);
      if (!last) continue;
      const at = typeof last.timestamp === "number" ? last.timestamp : 0;
      out[n] = {
        servedPrefix: (last.usage.input ?? 0) + (last.usage.cacheRead ?? 0) + (last.usage.cacheWrite ?? 0),
        lastCallAt: at,
        resetSince: compactions.some((t) => t > at),
      };
    }
    return out;
  }

  pi.registerVirtualModel<RouterState>({
    provider: "trp2",
    id: "adaptive",
    name: "trp2 adaptive router",
    thinkingLevels: ["low", "medium", "high"],
    contextWindow: 128_000,
    async route(request, ctx) {
      if (!priceChecked) {
        priceChecked = true;
        const catalog: Record<string, any> = {};
        for (const n of names) catalog[keyOf(n)] = ctx.modelRegistry.find(policy.models[n].provider, policy.models[n].id)?.cost;
        const mismatches = comparePrices(prices, catalog);
        trace.write("price_check", { sheet_checked_on: (prices as any).checked_on, mismatches, ok: mismatches.length === 0 });
      }
      const now = Date.now();
      const messages = request.messages as any[];
      const signals = extractSignals(messages, policy);
      const task = taskText(messages);
      const floors = matchedFloors(policy, task, signals.touched_paths);
      const state: RouterState = request.state ?? initialState();
      const prevKey = request.previous ? `${request.previous.model.provider}/${request.previous.model.id}` : null;
      const current = (prevKey && nameOfKey(prevKey)) || state.current;
      const st: RouterState = { ...state, current };
      const models = allowedByTier(policy).map((n) => ({ name: n, tier: policy.models[n].tier, label: policy.models[n].label }));
      const engineInput = { reason: request.reason, task_excerpt: task.slice(0, 6000), signals, current, models };
      const advice = request.reason === "direct" || request.reason === "retry"
        ? { engine: engine.name, model: current ?? policy.pinned_model, effort: "medium", confidence: 1, rationale: "not consulted", latency_ms: 0, cost_usd: 0, error: null }
        : await engine.advise(engineInput, ctx, request.signal);
      const medianLat: Record<string, number | null> = Object.fromEntries(names.map((n) => [n, median(latencies[keyOf(n)] ?? [])]));
      const d = decide({
        reason: request.reason,
        advice,
        signals,
        floors,
        state: st,
        policy,
        prices,
        cache: cacheViews(messages),
        now,
        spent_usd: spent,
        median_latency_ms: medianLat,
        routing_on: routingOn,
      });
      const spec = policy.models[d.model];
      const model = ctx.modelRegistry.find(spec.provider, spec.id);
      if (!model) throw new Error(`trp2: ${spec.provider}/${spec.id} is not in Pi's catalog or has no credentials`);
      if (d.switched) switches++;
      const toKey = keyOf(d.model);
      const chosen = d.switched && d.estimate.switch ? d.estimate.switch : d.estimate.stay;
      const record = {
        seq: d.state.seq,
        session: tag,
        level: "call",
        reason: request.reason,
        policy_version: policy.version,
        engine: {
          name: advice.engine,
          inputs: { ...engineInput, task_excerpt: task.slice(0, 300), signals: { ...signals, touched_paths: signals.touched_paths.slice(-10) } },
          output: advice,
        },
        rule: d.rule,
        rules: d.rules,
        forced: d.forced,
        floors,
        floor_tier: d.floor_tier,
        from: current ? { model: keyOf(current), effort: state.effort } : null,
        to: { model: toKey, effort: d.effort },
        switched: d.switched,
        estimate: d.estimate,
        chosen_estimate_usd: chosen.usd,
        lost: d.switched
          ? {
              thinking_blocks: (prevKey && signals.thinking_blocks[prevKey]) || 0,
              cache_prefix_tokens: d.estimate.stay.warm_tokens,
              note: "Pi drops the previous model's thinking blocks; its cached prefix cannot be read by the new model",
            }
          : null,
        spent_before_usd: spent,
        compactions_so_far: compactions.length,
      };
      trace.write("decision", record);
      decisions.push(record);
      pending = { seq: d.state.seq, model: toKey, started: now, estimate_usd: chosen.usd };
      return { model, thinkingLevel: d.effort as any, state: d.state };
    },
  });

  pi.on("message_end", async (event: any) => {
    const m = event.message;
    if (m?.role !== "assistant" || !m.usage) return;
    const key = `${m.provider}/${m.model}`;
    const p = pending && pending.model === key ? pending : null;
    pending = null;
    const latency = p ? Date.now() - p.started : null;
    if (latency != null) (latencies[key] ??= []).push(latency);
    const u = { input: m.usage.input ?? 0, output: m.usage.output ?? 0, cacheRead: m.usage.cacheRead ?? 0, cacheWrite: m.usage.cacheWrite ?? 0 };
    const reported = m.usage.cost?.total ?? 0;
    let atSheet: number | null = null;
    let atBasis: number | null = null;
    try {
      atSheet = costOfUsage(ratesFor(prices, key), u);
      atBasis = costOfUsage(decisionRates(prices, key, policy.pricing_basis), u);
    } catch {
      atSheet = null;
    }
    spent += reported;
    calls.push({ model: key, ...u, cost_usd: reported, cost_basis_usd: atBasis ?? reported, started_at: p?.started ?? (typeof m.timestamp === "number" ? m.timestamp : Date.now()), latency_ms: latency });
    trace.write("usage", {
      seq: p?.seq ?? null,
      session: tag,
      model: key,
      usage: { ...u, reasoning: m.usage.reasoning ?? null, totalTokens: m.usage.totalTokens ?? null },
      cost_reported_usd: reported,
      cost_at_sheet_usd: atSheet,
      cost_at_basis_usd: atBasis,
      pricing_basis: policy.pricing_basis,
      estimate_usd: p?.estimate_usd ?? null,
      estimate_error_usd: p && atBasis != null ? p.estimate_usd - atBasis : null,
      latency_ms: latency,
      stop_reason: m.stopReason,
      thinking_level: m.thinkingLevel ?? null,
    });
  });

  pi.on("session_compact", async (event: any) => {
    compactions.push(Date.now());
    trace.write("compaction", {
      session: tag,
      reason: event.reason,
      tokens_before: event.compactionEntry?.tokensBefore ?? null,
      note: "cache reset: the next call on every model starts cold",
    });
  });

  const writeReceipt = (when: string) => {
    if (!calls.length) return;
    const r = buildReceipt(calls, switches, (k) => decisionRates(prices, k, policy.pricing_basis), pinnedKey, policy.cache[policy.models[policy.pinned_model].provider].lifetime_seconds, subtasks);
    const text = receiptText(r, labels);
    trace.write("receipt", { session: tag, when, routing: routingOn ? "on" : "off", engine: engine.name, policy_version: policy.version, ...r });
    if (logDir) {
      writeFileSync(join(logDir, `receipt-${tag}.json`), JSON.stringify(r, null, 2));
      writeFileSync(join(logDir, `receipt-${tag}.txt`), text + "\n");
    }
    console.error(text);
  };
  pi.on("agent_settled", async () => writeReceipt("agent_settled"));
  pi.on("session_shutdown", async () => writeReceipt("session_shutdown"));

  pi.registerCommand("route", {
    description: "Explain recent routing decisions. /route off pins the policy's pinned model; /route on turns routing back on; /route receipt shows the receipt.",
    handler: async (args: string, ctx: any) => {
      const a = (args ?? "").trim();
      const say = (t: string) => (ctx.hasUI ? ctx.ui.notify(t, "info") : console.error(t));
      if (a === "off" || a === "on") {
        const target = a === "off"
          ? ctx.modelRegistry.find(policy.models[policy.pinned_model].provider, policy.models[policy.pinned_model].id)
          : ctx.modelRegistry.find("trp2", "adaptive");
        routingOn = a === "on";
        const ok = target ? await pi.setModel(target) : false;
        trace.write("routing_toggle", { session: tag, routing: a, model: target ? `${target.provider}/${target.id}` : null, ok });
        say(a === "off" ? `trp2: routing OFF. Pi is pinned to ${policy.models[policy.pinned_model].label}.` : "trp2: routing ON (trp2/adaptive).");
        return;
      }
      if (a === "receipt") {
        if (!calls.length) return say("trp2: no calls yet.");
        return say(receiptText(buildReceipt(calls, switches, (k) => decisionRates(prices, k, policy.pricing_basis), pinnedKey, policy.cache[policy.models[policy.pinned_model].provider].lifetime_seconds, subtasks), labels));
      }
      say(explainRecent(decisions, labels, a ? Number(a) || 5 : 5));
    },
  });

  pi.registerTool({
    name: "delegate",
    label: "Delegate",
    description: DELEGATE_DESCRIPTION,
    parameters: DELEGATE_PARAMETERS as any,
    async execute(toolCallId: string, params: any, signal: AbortSignal | undefined, _onUpdate: any, ctx: any) {
      const spec = buildSpec({ goal: params.goal, known: params.known ?? "", files: params.files ?? [], deliverable: params.deliverable, needs_strong: params.needs_strong }, policy.subtask.max_spec_chars);
      const floors = matchedFloors(policy, spec, params.files ?? []);
      const floorTier = floors.reduce((m, f) => Math.max(m, f.min_tier), 0);
      const choice = chooseSubtaskModel(policy, floorTier, !!params.needs_strong);
      const ms = policy.models[choice.model];
      const rates = decisionRates(prices, keyOf(choice.model), policy.pricing_basis);
      const specTokens = Math.ceil(spec.length / 4) + 3000;
      const estimate = { cache: "cold", cold_reason: "sub-task starts with an empty context", prompt_tokens: specTokens, usd_first_call: (specTokens * rates.input + 800 * rates.output) / 1e6 };
      const seq = decisions.length + 1;
      const rec = { seq, session: tag, level: "subtask", reason: "delegate", tool_call_id: toolCallId, policy_version: policy.version, rule: choice.rule, floors, to: { model: keyOf(choice.model), effort: ms.effort }, spec_chars: spec.length, spec, estimate };
      trace.write("decision", rec);
      decisions.push({ ...rec, switched: false, from: null });
      const child = await runChild(`${ms.provider}/${ms.id}`, ms.effort, spec, ctx.cwd ?? process.cwd(), signal);
      subtasks.push({ cost_usd: child.usage.cost.total });
      trace.write("subtask", { seq, session: tag, tool_call_id: toolCallId, model: child.model, calls: child.calls, usage: child.usage, cost_reported_usd: child.usage.cost.total, duration_ms: child.duration_ms, exit_code: child.exit_code, error: child.error });
      const body = child.text || `(sub-agent returned no text${child.error ? `: ${child.error.slice(0, 500)}` : ""})`;
      return {
        content: [{ type: "text", text: body.slice(0, 12000) }],
        details: { model: child.model, calls: child.calls, cost_usd: child.usage.cost.total },
        usage: child.usage as any,
        isError: child.exit_code !== 0 && !child.text,
      } as any;
    },
  } as any);
}
