// Plain-words explanation of decision records, used by the /route command and by
// scripts/route-explain.mjs (which prints the same text from a trace file).

const RULE_WORDS: Record<string, string> = {
  routing_off: "routing is switched off, so the pinned model answers",
  retry_stays: "this is a retry of a failed call, so it stays on the same model",
  direct_stays: "this is a request outside the agent loop (for example a compaction summary), so it stays on the current model",
  "step_up:first_edit": "the agent has started changing code, so the stronger model takes over",
  step_down: "the run has been quiet and the switch pays (or the cache was already cold), so it moved back to the cheaper model",
  "no_switch:does_not_pay": "the engine suggested a switch, but the estimate says switching costs more than staying over the next calls",
  cost_ceiling: "the task reached its cost ceiling, so it uses the cheapest model the floor allows",
};

const SIGNAL_WORDS: Record<string, string> = {
  failed_command: "a command failed",
  failing_tests: "tests are failing",
  repeated_edit: "the same file was edited several times",
  no_progress: "many calls passed without a code change",
};

export function ruleInWords(rule: string): string {
  if (RULE_WORDS[rule]) return RULE_WORDS[rule];
  const [head, tail = ""] = rule.split(":");
  if (head === "step_up") return `${tail.split("+").map((s) => SIGNAL_WORDS[s] ?? s).join(" and ")}, so it stepped up to the stronger model`;
  if (head === "floor") return `the work touches a protected area (${tail}), so it cannot go below the minimum tier`;
  if (head === "engine") return `the ${tail} engine's advice was followed`;
  if (head === "engine_low_confidence") return `the engine was unsure (confidence ${tail}), so it kept the current model`;
  if (head === "engine_model_not_allowed") return `the engine suggested ${tail}, which the policy does not allow`;
  if (head === "step_down_blocked") return `a move down was refused (${tail.replace(/_/g, " ")})`;
  if (head === "no_switch") return `a switch was refused (${tail.replace(/_/g, " ")})`;
  if (head === "latency_target") return `a switch was refused because that model is slower than the latency target`;
  if (head === "cost_ceiling") return RULE_WORDS.cost_ceiling;
  return rule;
}

const usd = (x: number | null | undefined) => (x == null ? "n/a" : `$${x.toFixed(5)}`);

export function explainDecision(d: any, labels: Record<string, string>): string {
  const to = labels[d.to?.model] ?? d.to?.model;
  const from = d.from?.model ? labels[d.from.model] ?? d.from.model : null;
  const verb = d.switched ? `switched from ${from} to ${to}` : from ? `stayed on ${to}` : `started on ${to}`;
  const e = d.estimate ?? {};
  let money = "";
  if (e.switch) {
    const stayLbl = labels[e.stay.model] ?? e.stay.model;
    const swLbl = labels[e.switch.model] ?? e.switch.model;
    money = ` Next call: ${stayLbl} ${usd(e.stay.usd)} (${e.stay.cache} cache) vs ${swLbl} ${usd(e.switch.usd)} (${e.switch.cache} cache); over ${e.horizon} calls ${usd(e.stay_over_horizon_usd)} vs ${usd(e.switch_over_horizon_usd)}.`;
  } else if (e.stay) {
    money = ` Estimated cost of this call: ${usd(e.stay.usd)} (${e.stay.cache} cache).`;
  }
  const lost = d.switched && d.lost ? ` The switch drops ${d.lost.thinking_blocks} thinking block(s) of the previous model and ${d.lost.cache_prefix_tokens} cached prompt tokens.` : "";
  return `#${d.seq} (${d.level}, ${d.reason}): ${verb} at ${d.to?.effort} effort, because ${ruleInWords(d.rule)}.${money}${lost}`;
}

export function explainRecent(decisions: any[], labels: Record<string, string>, n = 5): string {
  if (!decisions.length) return "trp2: no routing decisions yet in this session.";
  return decisions.slice(-n).map((d) => explainDecision(d, labels)).join("\n");
}
