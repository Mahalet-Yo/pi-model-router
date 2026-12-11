// Observation for INC-1 (policy field renamed): what the rule engine does when a policy key it
// reads is missing. Run: node interim/observations/policy-field-rename.mjs
import { readFileSync } from "node:fs";
import { decideRoute } from "../legacy/engines/rule-engine-test.js";

const policy = JSON.parse(readFileSync(new URL("../legacy/policy/default-policy.json", import.meta.url)));
const hard = { complexityScore: 0.8, toolCalls: 4, failedAttempts: 1, previousAttemptSucceeded: false, newIndependentTask: false };

console.log("policy as shipped     ->", decideRoute(hard, policy));

// A "schema v2" policy that renames one threshold key the engine reads.
const renamed = structuredClone(policy);
renamed.step_up.signals.min_complexity = renamed.step_up.signals.complexity_score_min;
delete renamed.step_up.signals.complexity_score_min;
console.log("one key renamed       ->", decideRoute(hard, renamed));

// Rename two keys: the hard task now silently stays on the default model.
const renamed2 = structuredClone(renamed);
renamed2.step_up.signals.min_tool_calls = renamed2.step_up.signals.tool_calls_min;
delete renamed2.step_up.signals.tool_calls_min;
console.log("two keys renamed      ->", decideRoute(hard, renamed2));
