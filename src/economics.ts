// Switch-cost model (DESIGN.md "Switch-cost model").
//
// For the next call on model M:
//   cost = warm * cacheRead + (prompt - warm) * firstPrice + output * outputPrice
// where `warm` is the part of the prompt M has already cached: the prompt M served on its last
// call, if that call was less than the provider's cache lifetime ago and no compaction happened
// since; `firstPrice` is the input price, or the cache-write price for providers that bill the
// first sight of a prefix as a cache write. A model the session never used, or whose cache has
// expired, starts cold. Providers that cache whole blocks (NVIDIA: 4,384 tokens) only count the
// whole blocks of the prefix as warm.
//
// One call is not the whole story: a switch is dearer now and may be cheaper later. So the
// decision compares total cost over the next `horizon` calls:
//   stay   = next(M) + (horizon - 1) * steady(M)
//   switch = next(N) + (horizon - 1) * steady(N)
// where steady() is a warm call with the prompt grown by the average growth per call.
import type { Rates } from "./prices.ts";
import type { CacheRule } from "./policy.ts";

export interface CacheView {
  /** Tokens of the prompt this model cached on its last call (0 if never used). */
  servedPrefix: number;
  /** Time of that call, ms since epoch (0 if never used). */
  lastCallAt: number;
  /** True if a compaction or other reset happened after that call. */
  resetSince: boolean;
}

export interface CallEstimate {
  model: string;
  cache: "warm" | "cold";
  cold_reason: string | null;
  prompt_tokens: number;
  warm_tokens: number;
  uncached_tokens: number;
  output_tokens: number;
  usd: number;
}

export interface SwitchEstimate {
  stay: CallEstimate;
  switch: CallEstimate | null;
  horizon: number;
  stay_over_horizon_usd: number | null;
  switch_over_horizon_usd: number | null;
  switch_pays: boolean | null;
}

const M = 1_000_000;

export function warmTokens(view: CacheView, rule: CacheRule, rates: Rates, now: number, prompt: number): { warm: number; reason: string | null } {
  if (rates.cacheRead <= 0 || rule.lifetime_seconds <= 0) return { warm: 0, reason: "provider has no cache discount" };
  if (view.lastCallAt <= 0 || view.servedPrefix <= 0) return { warm: 0, reason: "model not used yet in this session" };
  if (view.resetSince) return { warm: 0, reason: "compaction since last call" };
  const idle = (now - view.lastCallAt) / 1000;
  if (idle > rule.lifetime_seconds) return { warm: 0, reason: `idle ${Math.round(idle)}s > lifetime ${rule.lifetime_seconds}s` };
  const prefix = Math.min(view.servedPrefix, prompt);
  const block = rule.block_tokens ?? 0;
  const warm = block > 0 ? Math.floor(prefix / block) * block : prefix;
  if (warm <= 0) return { warm: 0, reason: `prefix ${prefix} shorter than one cache block (${block})` };
  return { warm, reason: null };
}

export function estimateCall(
  model: string,
  rates: Rates,
  rule: CacheRule,
  view: CacheView,
  now: number,
  promptTokens: number,
  outputTokens: number,
): CallEstimate {
  const { warm, reason } = warmTokens(view, rule, rates, now, promptTokens);
  const uncached = Math.max(0, promptTokens - warm);
  const firstPrice = rule.write_billed_as === "cacheWrite" ? rates.cacheWrite : rates.input;
  const usd = (warm * rates.cacheRead + uncached * firstPrice + outputTokens * rates.output) / M;
  return {
    model,
    cache: warm > 0 ? "warm" : "cold",
    cold_reason: warm > 0 ? null : reason,
    prompt_tokens: promptTokens,
    warm_tokens: warm,
    uncached_tokens: uncached,
    output_tokens: outputTokens,
    usd,
  };
}

/** A later call on the same model with its cache warm: the previous prompt is cached, growth is new. */
export function steadyCall(rates: Rates, rule: CacheRule, promptTokens: number, growth: number, outputTokens: number): number {
  const cached = rates.cacheRead > 0 && rule.lifetime_seconds > 0;
  const firstPrice = rule.write_billed_as === "cacheWrite" ? rates.cacheWrite : rates.input;
  if (!cached) return ((promptTokens + growth) * rates.input + outputTokens * rates.output) / M;
  return (promptTokens * rates.cacheRead + growth * firstPrice + outputTokens * rates.output) / M;
}

export interface SideInput {
  model: string;
  rates: Rates;
  rule: CacheRule;
  view: CacheView;
}

export function estimateSwitch(
  stay: SideInput,
  target: SideInput | null,
  now: number,
  promptTokens: number,
  outputTokens: number,
  growthPerCall: number,
  horizon: number,
): SwitchEstimate {
  const s = estimateCall(stay.model, stay.rates, stay.rule, stay.view, now, promptTokens, outputTokens);
  if (!target || target.model === stay.model) {
    return { stay: s, switch: null, horizon, stay_over_horizon_usd: null, switch_over_horizon_usd: null, switch_pays: null };
  }
  const t = estimateCall(target.model, target.rates, target.rule, target.view, now, promptTokens, outputTokens);
  const later = Math.max(0, horizon - 1);
  const stayTotal = s.usd + later * steadyCall(stay.rates, stay.rule, promptTokens, growthPerCall, outputTokens);
  const switchTotal = t.usd + later * steadyCall(target.rates, target.rule, promptTokens, growthPerCall, outputTokens);
  return {
    stay: s,
    switch: t,
    horizon,
    stay_over_horizon_usd: stayTotal,
    switch_over_horizon_usd: switchTotal,
    switch_pays: switchTotal < stayTotal,
  };
}

/** Cost of a reported usage at sheet prices: the "actual" side the estimate is checked against. */
export function costOfUsage(rates: Rates, u: { input: number; output: number; cacheRead: number; cacheWrite: number }): number {
  return (u.input * rates.input + u.cacheRead * rates.cacheRead + u.cacheWrite * rates.cacheWrite + u.output * rates.output) / M;
}
