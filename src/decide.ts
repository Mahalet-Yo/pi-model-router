// The policy. Takes the engine's advice and decides, applying the rules of policy/policy.json in
// a fixed order (POLICY.md lists the same order):
//   1 routing_off           routing switched off: the pinned model
//   2 retry / direct        retries and requests outside the agent loop stay on the current model
//   3 engine                start from the engine's advice; a model the policy does not allow, or
//                           low confidence, keeps the current model
//   3b session_start        the first call goes to session_start.model
//   4 step_up               a run signal (or the first edit) moves up to step_up.to
//   5 step_down             a move down needs a clean stretch and a cold cache or a paying switch
//   6 cost_ceiling          at the ceiling, the cheapest allowed model at or above the floor
//   7 floor                 never below the minimum tier of a sensitive path
//   7b compatibility        no switch to a model that refuses the history's tool calls (a step-up
//                           becomes an effort step-up); a floor still wins and fails closed
//   8 latency_target        a non-forced switch to a model slower than the target is refused
//   9 no_switch             a non-forced switch that is too soon after the last one, or that does
//                           not pay over the horizon, is refused
// Rules 7 runs after everything the engine and the run signals can do, so nothing in the task text
// can take a decision below a floor; it can only raise the tier.
import type { Policy } from "./policy.ts";
import { acceptsOtherModelsToolCalls, allowedByTier, modelKey } from "./policy.ts";
import type { Advice } from "./engines/types.ts";
import type { Signals } from "./signals.ts";
import { activeSignals } from "./signals.ts";
import type { CacheView, SwitchEstimate } from "./economics.ts";
import { estimateSwitch } from "./economics.ts";
import type { PriceSheet } from "./prices.ts";
import { decisionRates } from "./prices.ts";

export interface RouterState {
  current: string | null;
  effort: string | null;
  seq: number;
  calls_since_switch: number;
  clean_calls: number;
  first_edit_handled: boolean;
  switches: number;
}

export const initialState = (): RouterState => ({
  current: null,
  effort: null,
  seq: 0,
  calls_since_switch: 0,
  clean_calls: 0,
  first_edit_handled: false,
  switches: 0,
});

export interface DecideInput {
  reason: string;
  advice: Advice;
  signals: Signals;
  floors: { name: string; min_tier: number; matched: string }[];
  state: RouterState;
  policy: Policy;
  prices: PriceSheet;
  cache: Record<string, CacheView>;
  now: number;
  spent_usd: number;
  median_latency_ms: Record<string, number | null>;
  routing_on: boolean;
}

export interface Decision {
  model: string;
  effort: string;
  rule: string;
  rules: string[];
  switched: boolean;
  forced: string | null;
  floor_tier: number;
  estimate: SwitchEstimate;
  state: RouterState;
}

export function decide(i: DecideInput): Decision {
  const p = i.policy;
  const tier = (name: string) => p.models[name].tier;
  const byTier = allowedByTier(p);
  const cur = i.state.current;
  const rules: string[] = [];
  let candidate: string;
  let forced: string | null = null;
  let effort: string | null = null;
  const active = activeSignals(i.signals, p);
  const floorTier = i.floors.reduce((m, f) => Math.max(m, f.min_tier), 0);

  const finish = (model: string, eff: string, rule: string): Decision => {
    const switched = cur !== null && model !== cur;
    const other = model !== cur ? model : alternative(p, model);
    const estimate = estimateFor(i, cur ?? model, cur === null ? null : other);
    const st: RouterState = {
      ...i.state,
      current: model,
      effort: eff,
      seq: i.state.seq + 1,
      calls_since_switch: switched ? 0 : i.state.calls_since_switch + 1,
      clean_calls: active.length > 0 ? 0 : i.state.clean_calls + 1,
      first_edit_handled: i.state.first_edit_handled || i.signals.has_edited,
      switches: i.state.switches + (switched ? 1 : 0),
    };
    return { model, effort: eff, rule, rules: [...rules, rule], switched, forced, floor_tier: floorTier, estimate, state: st };
  };

  // 1 routing off
  if (!i.routing_on) return finish(p.pinned_model, p.models[p.pinned_model].effort, "routing_off");

  // 2 retries and direct requests
  if (cur && i.reason === "retry") return finish(cur, i.state.effort ?? p.models[cur].effort, "retry_stays");
  if (i.reason === "direct") {
    const m = cur ?? p.pinned_model;
    return finish(m, i.state.effort ?? p.models[m].effort, "direct_stays");
  }

  // 3 engine advice
  if (!p.allowed_models.includes(i.advice.model)) {
    candidate = cur ?? byTier[0];
    rules.push(`engine_model_not_allowed:${i.advice.model}`);
  } else if (cur && i.advice.confidence < p.no_switch.min_engine_confidence && i.advice.model !== cur) {
    candidate = cur;
    rules.push(`engine_low_confidence:${i.advice.confidence.toFixed(2)}`);
  } else {
    candidate = i.advice.model;
    effort = i.advice.effort;
    rules.push(`engine:${i.advice.engine}`);
  }

  // 3b session start: the first call goes to session_start.model
  if (!cur && p.session_start.model) {
    candidate = p.session_start.model;
    rules.push("session_start");
  }

  // 4 step up
  const up = p.step_up.to;
  if (active.length >= p.step_up.min_signals) {
    if (tier(candidate) < tier(up)) candidate = up;
    effort = p.step_up.effort_on_strong;
    forced = `step_up:${active.join("+")}`;
    rules.push(forced);
  } else if (p.step_up.first_edit_steps_up && i.signals.has_edited && !i.state.first_edit_handled) {
    if (tier(candidate) < tier(up)) candidate = up;
    forced = "step_up:first_edit";
    rules.push(forced);
  }

  // 5 step down
  if (!forced && cur && tier(candidate) < tier(cur)) {
    const est = estimateFor(i, cur, candidate);
    const curCold = est.stay.cache === "cold";
    const clean = i.state.clean_calls >= p.step_down.after_clean_calls;
    const cacheOk = p.step_down.only_when_cache_cold ? curCold : curCold || est.switch_pays === true;
    if (i.state.calls_since_switch < p.no_switch.min_calls_between_switches) {
      candidate = cur;
      rules.push(`no_switch:too_soon_${i.state.calls_since_switch}<${p.no_switch.min_calls_between_switches}`);
    } else if (!clean) {
      candidate = cur;
      rules.push(`step_down_blocked:clean_calls_${i.state.clean_calls}<${p.step_down.after_clean_calls}`);
    } else if (!cacheOk) {
      candidate = cur;
      rules.push(p.step_down.only_when_cache_cold ? "step_down_blocked:cache_warm" : "step_down_blocked:cache_warm_and_switch_does_not_pay");
    } else {
      candidate = tier(p.step_down.to) >= tier(candidate) ? p.step_down.to : candidate;
      forced = "step_down";
      rules.push(forced);
    }
  }

  // 6 cost ceiling
  if (i.spent_usd >= p.cost_ceiling_usd_per_task) {
    candidate = byTier.find((n) => tier(n) >= floorTier) ?? byTier[byTier.length - 1];
    forced = "cost_ceiling";
    rules.push(`cost_ceiling:${i.spent_usd.toFixed(4)}>=${p.cost_ceiling_usd_per_task}`);
  }

  // 7 floors
  if (tier(candidate) < floorTier) {
    candidate = byTier.find((n) => tier(n) >= floorTier) ?? byTier[byTier.length - 1];
    forced = `floor:${i.floors.map((f) => f.name).join("+")}`;
    rules.push(forced);
  }

  // 7b compatibility: a model that refuses other models' tool calls cannot take over a history
  // that has them. A step-up becomes an effort step-up on the current model. A floor still wins
  // (fail closed): the call goes to the floor model even though the provider will refuse it.
  if (cur && candidate !== cur && !acceptsOtherModelsToolCalls(p, candidate)) {
    const ownKey = modelKey(p.models[candidate]);
    const foreign = Object.entries(i.signals.tool_calls_by_model ?? {}).filter(([k, n]) => k !== ownKey && n > 0);
    if (foreign.length > 0) {
      if (forced?.startsWith("floor")) {
        rules.push("floor_over_compatibility:fail_closed");
      } else {
        rules.push(`no_switch:incompatible_history_${foreign.map(([k, n]) => `${k}x${n}`).join("+")}`);
        candidate = cur;
        if (forced?.startsWith("step_up") && active.length > 0) {
          effort = p.step_up.effort_on_strong;
          rules.push(`step_up_as_effort:${active.join("+")}`);
        }
        forced = null;
      }
    }
  }

  // 8 latency target (only for switches nothing forced)
  if (cur && candidate !== cur && !forced) {
    const lat = i.median_latency_ms[candidate];
    const curLat = i.median_latency_ms[cur];
    if (lat != null && lat > p.latency_target_ms && (curLat == null || curLat <= p.latency_target_ms)) {
      rules.push(`latency_target:${candidate}_median_${Math.round(lat)}ms>${p.latency_target_ms}`);
      candidate = cur;
    }
  }

  // 9 no switch (only for switches nothing forced; floors and the ceiling are never overridden)
  if (cur && candidate !== cur && !forced) {
    if (i.state.calls_since_switch < p.no_switch.min_calls_between_switches) {
      rules.push(`no_switch:too_soon_${i.state.calls_since_switch}<${p.no_switch.min_calls_between_switches}`);
      candidate = cur;
    } else {
      const est = estimateFor(i, cur, candidate);
      if (est.switch_pays === false) {
        rules.push("no_switch:does_not_pay");
        candidate = cur;
      }
    }
  }

  let eff = p.models[candidate].effort;
  const effortStepUp = rules.some((r) => r.startsWith("step_up_as_effort"));
  if ((forced?.startsWith("step_up") && active.length > 0) || effortStepUp) eff = p.step_up.effort_on_strong;
  else if (candidate === i.advice.model && effort) eff = effort;
  const rule = rules.pop() ?? "engine";
  return finish(candidate, eff, rule);
}

function alternative(p: Policy, model: string): string {
  return p.allowed_models.find((n) => n !== model) ?? model;
}

export function estimateFor(i: DecideInput, stayName: string, targetName: string | null) {
  const p = i.policy;
  const side = (n: string) => {
    const spec = p.models[n];
    const key = modelKey(spec);
    return {
      model: key,
      rates: decisionRates(i.prices, key, p.pricing_basis),
      rule: p.cache[spec.provider],
      view: i.cache[n] ?? { servedPrefix: 0, lastCallAt: 0, resetSince: false },
    };
  };
  return estimateSwitch(
    side(stayName),
    targetName && targetName !== stayName ? side(targetName) : null,
    i.now,
    i.signals.prompt_tokens_est,
    i.signals.avg_output_tokens,
    i.signals.avg_growth_tokens,
    p.no_switch.payback_horizon_calls,
  );
}
