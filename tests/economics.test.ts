import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateCall, estimateSwitch, costOfUsage } from "../src/economics.ts";
import { comparePrices } from "../src/prices.ts";
import { prices } from "./helpers.ts";

const G = prices.models["google/gemini-3.8-flash"];
const C = prices.models["cloudflare-workers-ai/@cf/openai/gpt-oss-20b"];
const gRule = { lifetime_seconds: 300, write_billed_as: "input" as const };
const cRule = { lifetime_seconds: 0, write_billed_as: "input" as const };
const now = 1_000_000_000;
const warm = { servedPrefix: 60_000, lastCallAt: now - 30_000, resetSince: false };
const never = { servedPrefix: 0, lastCallAt: 0, resetSince: false };

test("the brief's worked example: 60k prefix, read 0.05x, write 1.25x, target one fifth the price", () => {
  const frontier = { input: 5, output: 25, cacheRead: 0.25, cacheWrite: 6.25 };
  const fifth = { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 };
  const anth = { lifetime_seconds: 300, write_billed_as: "cacheWrite" as const };
  const stay = estimateCall("f", frontier, anth, warm, now, 60_000, 0);
  const sw = estimateCall("c", fifth, anth, never, now, 60_000, 0);
  // in frontier input-token equivalents: 3,000 vs 15,000
  assert.equal(Math.round((stay.usd * 1e6) / frontier.input), 3000);
  assert.equal(Math.round((sw.usd * 1e6) / frontier.input), 15000);
});

test("staying warm on Gemini beats switching to uncached gpt-oss on a large prefix", () => {
  const e = estimateSwitch(
    { model: "g", rates: G, rule: gRule, view: warm },
    { model: "c", rates: C, rule: cRule, view: never },
    now, 60_000, 400, 1500, 5,
  );
  // stay: 60000*0.075 + 400*3.75 = 4500 + 1500 = 6000 micro-USD; switch: 60000*0.2 + 400*0.3 = 12120
  assert.ok(Math.abs(e.stay.usd - 0.006) < 1e-9);
  assert.ok(Math.abs(e.switch!.usd - 0.01212) < 1e-9);
  assert.equal(e.switch_pays, false);
});

test("on a small prefix with long outputs the cheap model pays", () => {
  const e = estimateSwitch(
    { model: "g", rates: G, rule: gRule, view: { servedPrefix: 5000, lastCallAt: now - 1000, resetSince: false } },
    { model: "c", rates: C, rule: cRule, view: never },
    now, 6000, 2000, 1000, 5,
  );
  assert.equal(e.switch_pays, true);
});

test("cache goes cold after the lifetime and after a compaction", () => {
  const idle = estimateCall("g", G, gRule, { servedPrefix: 60_000, lastCallAt: now - 301_000, resetSince: false }, now, 60_000, 0);
  assert.equal(idle.cache, "cold");
  assert.match(idle.cold_reason!, /idle/);
  const comp = estimateCall("g", G, gRule, { ...warm, resetSince: true }, now, 60_000, 0);
  assert.equal(comp.cache, "cold");
  assert.match(comp.cold_reason!, /compaction/);
});

test("cost of reported usage at sheet prices", () => {
  const c = costOfUsage(G, { input: 1_000_000, output: 0, cacheRead: 1_000_000, cacheWrite: 0 });
  assert.ok(Math.abs(c - 0.825) < 1e-12);
});

test("cost guard flags a sheet price that differs from the catalog (INC-3)", () => {
  const mism = comparePrices(prices, { "google/gemini-3.8-flash": { ...G, output: 2.5 } });
  assert.deepEqual(mism, [{ model: "google/gemini-3.8-flash", field: "output", sheet: 3.75, catalog: 2.5 }]);
});

test("a provider that caches whole blocks only counts the whole blocks as warm", async () => {
  const { warmTokens } = await import("../src/economics.ts");
  const rule = { lifetime_seconds: 300, write_billed_as: "input" as const, block_tokens: 4384 };
  const rates = { input: 0.5, output: 2.15, cacheRead: 0.1, cacheWrite: 0 };
  const now = Date.now();
  assert.equal(warmTokens({ servedPrefix: 23003, lastCallAt: now - 1000, resetSince: false }, rule, rates, now, 24000).warm, 21920);
  assert.equal(warmTokens({ servedPrefix: 3000, lastCallAt: now - 1000, resetSince: false }, rule, rates, now, 4000).warm, 0);
});
