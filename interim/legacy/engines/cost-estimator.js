const PER_MILLION = 1_000_000;

export function estimateModelCost(rates, tokens) {
  const uncachedInput = Math.max(
    0,
    tokens.inputTokens - tokens.cachedInputTokens,
  );

  return (
    uncachedInput * rates.input +
    tokens.outputTokens * rates.output +
    tokens.cachedInputTokens * rates.cacheRead +
    tokens.cacheWriteTokens * rates.cacheWrite
  ) / PER_MILLION;
}

export function estimateSwitchCost(
  currentRates,
  targetRates,
  stayTokens,
  switchTokens,
) {
  const stayCostUsd = estimateModelCost(currentRates, stayTokens);
  const switchCostUsd = estimateModelCost(targetRates, switchTokens);
  const savingsUsd = stayCostUsd - switchCostUsd;

  return {
    stayCostUsd,
    switchCostUsd,
    savingsUsd,
    switchIsCheaper: savingsUsd > 0,
  };
}
