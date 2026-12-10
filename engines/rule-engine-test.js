export function decideRoute(signals, policy) {
  const rules = policy.step_up.signals;

  const matched = [
    signals.complexityScore >= rules.complexity_score_min,
    signals.toolCalls >= rules.tool_calls_min,
    signals.failedAttempts >= rules.failed_attempts_min
  ].filter(Boolean).length;

  if (matched >= policy.step_up.minimum_signals) {
    return {
      selectedModel: policy.step_up.target_model,
      reason: "step_up_signals_matched",
      signalsMatched: matched
    };
  }

  const down = policy.step_down.conditions;

  if (
    signals.newIndependentTask &&
    signals.complexityScore <= down.complexity_score_max &&
    signals.previousAttemptSucceeded
  ) {
    return {
      selectedModel: policy.step_down.target_model,
      reason: "step_down_conditions_met",
      signalsMatched: 0
    };
  }

  return {
    selectedModel: policy.default_model,
    reason: "default_policy",
    signalsMatched: matched
  };
}
