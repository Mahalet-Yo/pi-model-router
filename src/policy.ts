// Loads and validates policy/policy.json. Every key the router reads is checked here, so a
// renamed or missing key stops the run with an error instead of silently changing behaviour
// (the INC-1 mechanism from the interim).
import { readFileSync } from "node:fs";

export interface ModelSpec {
  provider: string;
  id: string;
  tier: number;
  effort: string;
  label: string;
}

export interface Floor {
  name: string;
  paths: string[];
  min_tier: number;
  why: string;
}

export interface CacheRule {
  lifetime_seconds: number;
  write_billed_as: "input" | "cacheWrite";
  /** The provider caches whole blocks of this many tokens (0 = any length). */
  block_tokens: number;
}

export interface Policy {
  version: string;
  models: Record<string, ModelSpec>;
  allowed_models: string[];
  pinned_model: string;
  session_start: { model: string | null };
  pricing_basis: "paid" | "list";
  compatibility: Record<string, { accepts_other_models_tool_calls: boolean } | string>;
  cost_ceiling_usd_per_task: number;
  latency_target_ms: number;
  floors: Floor[];
  step_up: {
    to: string;
    signals: string[];
    min_signals: number;
    repeated_edit_count: number;
    no_progress_calls: number;
    recent_tool_results: number;
    first_edit_steps_up: boolean;
    effort_on_strong: string;
  };
  step_down: { to: string; after_clean_calls: number; only_when_cache_cold: boolean; requires_edit: boolean };
  no_switch: {
    min_calls_between_switches: number;
    min_engine_confidence: number;
    payback_horizon_calls: number;
  };
  cache: Record<string, CacheRule>;
  subtask: { default_model: string; max_spec_chars: number };
}

export const KNOWN_SIGNALS = ["failed_command", "failing_tests", "repeated_edit", "no_progress"];

function need(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`trp2 policy invalid: ${msg}`);
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function validatePolicy(p: any): Policy {
  need(p && typeof p === "object", "not an object");
  need(typeof p.version === "string" && /^\d+\.\d+\.\d+$/.test(p.version), "version must be x.y.z");
  need(p.models && typeof p.models === "object", "models missing");
  for (const [name, m] of Object.entries<any>(p.models)) {
    need(typeof m.provider === "string" && typeof m.id === "string", `models.${name} needs provider and id`);
    need(isNum(m.tier), `models.${name}.tier must be a number`);
    need(typeof m.effort === "string", `models.${name}.effort missing`);
    need(typeof m.label === "string", `models.${name}.label missing`);
  }
  need(Array.isArray(p.allowed_models) && p.allowed_models.length > 0, "allowed_models must be a non-empty list");
  for (const n of p.allowed_models) need(p.models[n], `allowed_models names unknown model ${n}`);
  need(p.models[p.pinned_model], "pinned_model must name a model");
  need(p.session_start && (p.session_start.model === null || p.allowed_models.includes(p.session_start.model)), "session_start.model must be null or an allowed model");
  need(p.pricing_basis === "paid" || p.pricing_basis === "list", "pricing_basis must be paid or list");
  need(p.compatibility && typeof p.compatibility === "object", "compatibility missing");
  for (const n of p.allowed_models) {
    const c = p.compatibility[p.models[n].provider];
    need(c && typeof c.accepts_other_models_tool_calls === "boolean", `compatibility.${p.models[n].provider}.accepts_other_models_tool_calls must be true or false`);
  }
  need(isNum(p.cost_ceiling_usd_per_task) && p.cost_ceiling_usd_per_task > 0, "cost_ceiling_usd_per_task must be > 0");
  need(isNum(p.latency_target_ms) && p.latency_target_ms > 0, "latency_target_ms must be > 0");
  need(Array.isArray(p.floors), "floors must be a list");
  for (const f of p.floors) {
    need(typeof f.name === "string" && Array.isArray(f.paths) && f.paths.length > 0, "each floor needs name and paths");
    need(isNum(f.min_tier), `floor ${f.name} needs min_tier`);
  }
  const su = p.step_up;
  need(su && p.models[su.to], "step_up.to must name a model");
  need(Array.isArray(su.signals) && su.signals.every((s: string) => KNOWN_SIGNALS.includes(s)), `step_up.signals must be from ${KNOWN_SIGNALS.join(", ")}`);
  need(isNum(su.min_signals) && su.min_signals >= 1, "step_up.min_signals must be >= 1");
  for (const k of ["repeated_edit_count", "no_progress_calls", "recent_tool_results"]) need(isNum(su[k]) && su[k] >= 1, `step_up.${k} must be >= 1`);
  need(typeof su.first_edit_steps_up === "boolean", "step_up.first_edit_steps_up must be true or false");
  need(typeof su.effort_on_strong === "string", "step_up.effort_on_strong missing");
  const sd = p.step_down;
  need(sd && p.models[sd.to], "step_down.to must name a model");
  need(isNum(sd.after_clean_calls) && sd.after_clean_calls >= 1, "step_down.after_clean_calls must be >= 1");
  need(typeof sd.only_when_cache_cold === "boolean", "step_down.only_when_cache_cold must be true or false");
  need(typeof sd.requires_edit === "boolean", "step_down.requires_edit must be true or false");
  const ns = p.no_switch;
  need(ns && isNum(ns.min_calls_between_switches), "no_switch.min_calls_between_switches missing");
  need(isNum(ns.min_engine_confidence), "no_switch.min_engine_confidence missing");
  need(isNum(ns.payback_horizon_calls) && ns.payback_horizon_calls >= 1, "no_switch.payback_horizon_calls must be >= 1");
  need(p.cache && typeof p.cache === "object", "cache missing");
  for (const n of p.allowed_models) {
    const prov = p.models[n].provider;
    need(p.cache[prov] && isNum(p.cache[prov].lifetime_seconds), `cache.${prov}.lifetime_seconds missing`);
    need(["input", "cacheWrite"].includes(p.cache[prov].write_billed_as), `cache.${prov}.write_billed_as must be input or cacheWrite`);
    need(isNum(p.cache[prov].block_tokens) && p.cache[prov].block_tokens >= 0, `cache.${prov}.block_tokens must be a number >= 0`);
  }
  need(p.subtask && p.models[p.subtask.default_model], "subtask.default_model must name a model");
  need(isNum(p.subtask.max_spec_chars), "subtask.max_spec_chars missing");
  return p as Policy;
}

export function loadPolicy(path: string): Policy {
  return validatePolicy(JSON.parse(readFileSync(path, "utf8")));
}

/** Allowed model names, cheapest tier first. */
export function allowedByTier(p: Policy): string[] {
  return [...p.allowed_models].sort((a, b) => p.models[a].tier - p.models[b].tier);
}

export function acceptsOtherModelsToolCalls(p: Policy, name: string): boolean {
  return (p.compatibility[p.models[name].provider] as any).accepts_other_models_tool_calls;
}

export function modelKey(m: { provider: string; id: string }): string {
  return `${m.provider}/${m.id}`;
}
