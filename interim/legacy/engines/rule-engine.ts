export interface RoutingSignals {
  complexityScore: number;
  toolCalls: number;
  failedAttempts: number;
  previousAttemptSucceeded: boolean;
  newIndependentTask: boolean;
}

export interface RoutingPolicy {
  default_model: string;
  step_up: {
    target_model: string;
    signals: {
      complexity_score_min: number;
      tool_calls_min: number;
      failed_attempts_min: number;
    };
    minimum_signals: number;
  };
  step_down: {
    target_model: string;
    conditions: {
      new_independent_task: boolean;
      complexity_score_max: number;
      previous_attempt_succeeded: boolean;
    };
  };
}

export interface RoutingDecision {
  selectedModel: string;
  reason: string;
  signalsMatched: number;
}

export function decideRoute(
  signals: RoutingSignals,
  policy: RoutingPolicy,
): RoutingDecision {
  const rules = policy.step_up.signals;

  const matched = [
    signals.complexityScore >= rules.complexity_score_min,
    signals.toolCalls >= rules.tool_calls_min,
    signals.failedAttempts >= rules.failed_attempts_min,
  ].filter(Boolean).length;

  if (matched >= policy.step_up.minimum_signals) {
    return {
      selectedModel: policy.step_up.target_model,
      reason: "step_up_signals_matched",
      signalsMatched: matched,
    };
  }

  const down = policy.step_down.conditions;

  if (
    down.new_independent_task &&
    signals.newIndependentTask &&
    signals.complexityScore <= down.complexity_score_max &&
    down.previous_attempt_succeeded &&
    signals.previousAttemptSucceeded
  ) {
    return {
      selectedModel: policy.step_down.target_model,
      reason: "step_down_conditions_met",
      signalsMatched: 0,
    };
  }

  return {
    selectedModel: policy.default_model,
    reason: "default_policy",
    signalsMatched: matched,
  };
}
