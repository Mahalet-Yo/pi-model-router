// Price sheet (prices/prices.json) and the cost guard: at run time the sheet is compared with
// the prices in Pi's model registry, and every mismatch is recorded in the trace so a stale
// sheet cannot silently drive switch decisions (the INC-3 mechanism from the interim).
import { readFileSync } from "node:fs";

export interface Rates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface PriceSheet {
  checked_on: string;
  source: string;
  models: Record<string, Rates>;
  list_prices?: Record<string, Rates>;
}

export function loadPrices(path: string): PriceSheet {
  const s = JSON.parse(readFileSync(path, "utf8"));
  if (!s || typeof s.models !== "object") throw new Error("trp2 prices invalid: models missing");
  for (const [k, r] of Object.entries<any>(s.models)) {
    for (const f of ["input", "output", "cacheRead", "cacheWrite"]) {
      if (typeof r[f] !== "number") throw new Error(`trp2 prices invalid: ${k}.${f} missing`);
    }
  }
  return s as PriceSheet;
}

export interface PriceCheck {
  model: string;
  field: string;
  sheet: number;
  catalog: number;
}

/** Compare sheet prices with catalog prices (USD per million tokens). */
export function comparePrices(sheet: PriceSheet, catalog: Record<string, Rates | undefined>): PriceCheck[] {
  const out: PriceCheck[] = [];
  for (const [model, rates] of Object.entries(sheet.models)) {
    const cat = catalog[model];
    if (!cat) continue;
    for (const f of ["input", "output", "cacheRead", "cacheWrite"] as const) {
      if (Math.abs((cat[f] ?? 0) - rates[f]) > 1e-9) out.push({ model, field: f, sheet: rates[f], catalog: cat[f] ?? 0 });
    }
  }
  return out;
}

/** Prices for decisions: list price when the policy says so and one exists, else the paid price. */
export function decisionRates(sheet: PriceSheet, model: string, basis: "paid" | "list"): Rates {
  if (basis === "list" && sheet.list_prices?.[model]) return sheet.list_prices[model];
  return ratesFor(sheet, model);
}

export function ratesFor(sheet: PriceSheet, model: string): Rates {
  const r = sheet.models[model];
  if (!r) throw new Error(`trp2 prices: no price for ${model}`);
  return r;
}
