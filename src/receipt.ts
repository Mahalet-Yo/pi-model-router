// End-of-task receipt (requirement 7): model mix, cost, cache hit rate, switches, and the
// ESTIMATED cost of the same calls pinned to configuration A's model.
import type { Rates } from "./prices.ts";

export interface CallRecord {
  model: string; // provider/id
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost_usd: number; // as Pi reported it (catalog prices = what was paid)
  cost_basis_usd?: number; // the same usage at the policy's pricing basis (list prices)
  started_at: number;
  latency_ms: number | null;
}

export interface Receipt {
  calls: number;
  switches: number;
  model_mix: Record<string, { calls: number; input: number; cacheRead: number; cacheWrite: number; output: number; cost_usd: number }>;
  cost_usd: number;
  cost_at_basis_usd: number;
  cost_split_usd: { cached_input: number; uncached_input: number; output: number };
  cache_hit_rate: number;
  median_latency_ms: number | null;
  pinned_estimate: { model: string; cost_usd: number; label: string; method: string };
  subtasks: { count: number; cost_usd: number };
}

const M = 1_000_000;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function buildReceipt(
  calls: CallRecord[],
  switches: number,
  rates: (model: string) => Rates,
  pinnedModel: string,
  pinnedCache: number | { lifetime_seconds: number; block_tokens?: number },
  subtasks: { cost_usd: number }[],
): Receipt {
  const pinnedLifetimeSec = typeof pinnedCache === "number" ? pinnedCache : pinnedCache.lifetime_seconds;
  const block = typeof pinnedCache === "number" ? 0 : pinnedCache.block_tokens ?? 0;
  const mix: Receipt["model_mix"] = {};
  let cost = 0;
  let costBasis = 0;
  const split = { cached_input: 0, uncached_input: 0, output: 0 };
  let prompt = 0;
  let cached = 0;
  for (const c of calls) {
    const m = (mix[c.model] ??= { calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, cost_usd: 0 });
    m.calls++;
    m.input += c.input;
    m.cacheRead += c.cacheRead;
    m.cacheWrite += c.cacheWrite;
    m.output += c.output;
    m.cost_usd += c.cost_usd;
    cost += c.cost_usd;
    costBasis += c.cost_basis_usd ?? c.cost_usd;
    const r = rates(c.model);
    split.cached_input += (c.cacheRead * r.cacheRead) / M;
    split.uncached_input += (c.input * r.input + c.cacheWrite * r.cacheWrite) / M;
    split.output += (c.output * r.output) / M;
    prompt += c.input + c.cacheRead + c.cacheWrite;
    cached += c.cacheRead;
  }

  // Pinned estimate: the same calls, all on the pinned model. A call that really ran on the pinned
  // model counts at its measured cost. Any other call is priced at the pinned model's rates, its
  // prompt counted as cached up to the previous call's prompt (whole cache blocks only) when the
  // gap is inside the cache lifetime.
  const pr = rates(pinnedModel);
  let pinned = 0;
  let prevPrompt = 0;
  let prevAt = 0;
  calls.forEach((c, idx) => {
    const p = c.input + c.cacheRead + c.cacheWrite;
    if (c.model === pinnedModel) {
      pinned += c.cost_basis_usd ?? (c.cacheRead * pr.cacheRead + (c.input + c.cacheWrite) * pr.input + c.output * pr.output) / M;
    } else {
      const prefix = idx > 0 && (c.started_at - prevAt) / 1000 <= pinnedLifetimeSec ? Math.min(prevPrompt, p) : 0;
      const warm = block > 0 ? Math.floor(prefix / block) * block : prefix;
      pinned += (warm * pr.cacheRead + (p - warm) * pr.input + c.output * pr.output) / M;
    }
    prevPrompt = p;
    prevAt = c.started_at;
  });

  const subCost = subtasks.reduce((n, s) => n + s.cost_usd, 0);
  return {
    calls: calls.length,
    switches,
    model_mix: mix,
    cost_usd: cost + subCost,
    cost_at_basis_usd: costBasis + subCost,
    cost_split_usd: split,
    cache_hit_rate: prompt ? cached / prompt : 0,
    median_latency_ms: median(calls.map((c) => c.latency_ms).filter((x): x is number => x != null)),
    pinned_estimate: {
      model: pinnedModel,
      cost_usd: pinned,
      label: "ESTIMATE, not a measurement",
      method: "calls that ran on the pinned model at their measured cost; other calls' token counts priced at the pinned model's rates (pricing basis), cached up to the previous prompt in whole cache blocks when inside the cache lifetime",
    },
    subtasks: { count: subtasks.length, cost_usd: subCost },
  };
}

export function receiptText(r: Receipt, labels: Record<string, string>): string {
  const lines = [
    "trp2 routing receipt",
    `  calls: ${r.calls}   switches: ${r.switches}   sub-tasks: ${r.subtasks.count}`,
    "  model mix:",
    ...Object.entries(r.model_mix).map(([m, x]) => `    ${labels[m] ?? m}: ${x.calls} calls, $${x.cost_usd.toFixed(4)}`),
    `  cost paid: $${r.cost_usd.toFixed(4)}   at list prices: $${r.cost_at_basis_usd.toFixed(4)}`,
    `  list-price split: (cached input $${r.cost_split_usd.cached_input.toFixed(4)}, uncached input $${r.cost_split_usd.uncached_input.toFixed(4)}, output $${r.cost_split_usd.output.toFixed(4)})`,
    `  cache hit rate: ${(100 * r.cache_hit_rate).toFixed(1)}%`,
    `  median latency per call: ${r.median_latency_ms == null ? "n/a" : Math.round(r.median_latency_ms) + " ms"}`,
    `  ESTIMATE if pinned to ${labels[r.pinned_estimate.model] ?? r.pinned_estimate.model}: $${r.pinned_estimate.cost_usd.toFixed(4)} (an estimate, not a measurement)`,
  ];
  return lines.join("\n");
}
