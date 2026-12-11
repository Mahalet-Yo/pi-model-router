export interface ModelRates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface TokenEstimate {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
}

export interface SwitchCostEstimate {
  stayCostUsd: number;
  switchCostUsd: number;
  savingsUsd: number;
  switchIsCheaper: boolean;
}

const PER_MILLION = 1_000_000;

export function estimateModelCost(
  rates: ModelRates,
  tokens: TokenEstimate,
): number {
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
  currentRates: ModelRates,
  targetRates: ModelRates,
  stayTokens: TokenEstimate,
  switchTokens: TokenEstimate,
): SwitchCostEstimate {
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
