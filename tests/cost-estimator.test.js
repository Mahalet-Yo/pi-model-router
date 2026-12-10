import test from "node:test";
import assert from "node:assert/strict";

import {
  estimateModelCost,
  estimateSwitchCost,
} from "../engines/cost-estimator.js";

const gemini = {
  input: 0.3,
  output: 2.5,
  cacheRead: 0.03,
  cacheWrite: 0,
};

const cloudflare = {
  input: 0.2,
  output: 0.3,
  cacheRead: 0,
  cacheWrite: 0,
};

test("calculates cost including cached input", () => {
  const cost = estimateModelCost(gemini, {
    inputTokens: 1000,
    outputTokens: 500,
    cachedInputTokens: 200,
    cacheWriteTokens: 0,
  });

  assert.ok(Math.abs(cost - 0.001496) < 1e-10);
});

test("identifies a cheaper Cloudflare switch", () => {
  const result = estimateSwitchCost(
    gemini,
    cloudflare,
    {
      inputTokens: 10000,
      outputTokens: 2000,
      cachedInputTokens: 2000,
      cacheWriteTokens: 0,
    },
    {
      inputTokens: 10000,
      outputTokens: 2000,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    },
  );

  assert.equal(result.switchIsCheaper, true);
  assert.ok(result.savingsUsd > 0);
});

test("identifies when switching is more expensive", () => {
  const result = estimateSwitchCost(
    cloudflare,
    gemini,
    {
      inputTokens: 10000,
      outputTokens: 2000,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      inputTokens: 10000,
      outputTokens: 2000,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    },
  );

  assert.equal(result.switchIsCheaper, false);
  assert.ok(result.savingsUsd < 0);
});
