import { loadPolicy } from "../src/policy.ts";
import { loadPrices } from "../src/prices.ts";
import { extractSignals } from "../src/signals.ts";
import { initialState, type DecideInput } from "../src/decide.ts";
import type { Advice } from "../src/engines/types.ts";

export const policy = loadPolicy(new URL("../policy/policy.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
export const prices = loadPrices(new URL("../prices/prices.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

let id = 0;
export const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
export function assistant(model: string, calls: { name: string; args: any }[] = [], usage?: any, ts = Date.now()) {
  const [provider, ...rest] = model.split("/");
  return {
    role: "assistant",
    provider,
    model: rest.join("/"),
    timestamp: ts,
    usage: usage ?? { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, totalTokens: 1200, cost: { total: 0 } },
    content: calls.map((c) => ({ type: "toolCall", id: `t${++id}`, name: c.name, arguments: c.args })),
  };
}
export function result(call: any, text: string, isError = false) {
  const tc = call.content.find((b: any) => b.type === "toolCall");
  return { role: "toolResult", toolCallId: tc.id, toolName: tc.name, isError, content: [{ type: "text", text }] };
}

export const advice = (model: string, confidence = 0.8, effort = "medium"): Advice => ({
  engine: "test",
  model,
  effort,
  confidence,
  rationale: "test",
  latency_ms: 0,
  cost_usd: 0,
  error: null,
});

export function input(messages: any[], over: Partial<DecideInput> = {}): DecideInput {
  return {
    reason: "continuation",
    advice: advice("cheap"),
    signals: extractSignals(messages, policy),
    floors: [],
    state: initialState(),
    policy,
    prices,
    cache: {},
    now: Date.now(),
    spent_usd: 0,
    median_latency_ms: {},
    routing_on: true,
    ...over,
  };
}
