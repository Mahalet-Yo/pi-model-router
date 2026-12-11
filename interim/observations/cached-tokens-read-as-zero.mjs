// Observation for INC-2 (usage reported differently): what the plugin's cost estimator returns
// when the cached-token count arrives under a field it does not read (so it is 0).
// Prices: Gemini 3.5 Flash-Lite, USD per 1M tokens (Gemini pricing page): input 0.30,
// output 2.50, cached input 0.03. Run: node interim/observations/cached-tokens-read-as-zero.mjs
import { estimateModelCost } from "../legacy/engines/cost-estimator.js";

const flashLite = { input: 0.30, output: 2.50, cacheRead: 0.03, cacheWrite: 0 };
const request = { inputTokens: 24000, outputTokens: 800, cacheWriteTokens: 0 };

const billed = estimateModelCost(flashLite, { ...request, cachedInputTokens: 16800 }); // 70% cache hits
const metered = estimateModelCost(flashLite, { ...request, cachedInputTokens: 0 });    // field not found

console.log(`cost with cached tokens read : $${billed.toFixed(6)} per request`);
console.log(`cost with cached tokens = 0  : $${metered.toFixed(6)} per request`);
console.log(`overstatement                : ${(metered / billed).toFixed(2)}x`);
