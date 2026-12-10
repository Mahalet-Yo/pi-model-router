import { test } from "node:test";
import assert from "node:assert/strict";
import { decideRoute } from "../engines/rule-engine-test.js";

const policy = {
  default_model: "gemini",
  step_up: {
    target_model: "cloudflare",
    signals: {
      complexity_score_min: 0.7,
      tool_calls_min: 3,
      failed_attempts_min: 1
    },
    minimum_signals: 2
  },
  step_down: {
    target_model: "gemini",
    conditions: {
      new_independent_task: true,
      complexity_score_max: 0.3,
      previous_attempt_succeeded: true
    }
  }
};

test("steps up when at least two signals match", () => {
  const result = decideRoute({
    complexityScore: 0.8,
    toolCalls: 4,
    failedAttempts: 0,
    previousAttemptSucceeded: false,
    newIndependentTask: false
  }, policy);

  assert.equal(result.selectedModel, "cloudflare");
  assert.equal(result.signalsMatched, 2);
});

test("keeps the default model when signals are insufficient", () => {
  const result = decideRoute({
    complexityScore: 0.2,
    toolCalls: 1,
    failedAttempts: 0,
    previousAttemptSucceeded: false,
    newIndependentTask: false
  }, policy);

  assert.equal(result.selectedModel, "gemini");
  assert.equal(result.reason, "default_policy");
});

test("steps down for a successful, simple independent task", () => {
  const result = decideRoute({
    complexityScore: 0.2,
    toolCalls: 1,
    failedAttempts: 0,
    previousAttemptSucceeded: true,
    newIndependentTask: true
  }, policy);

  assert.equal(result.selectedModel, "gemini");
  assert.equal(result.reason, "step_down_conditions_met");
});
