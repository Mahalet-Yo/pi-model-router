// Rebuild a run's receipt from the plugin's raw trace when the run was killed before Pi's
// session_shutdown (Harbor's agent timeout), using the same buildReceipt the plugin calls.
//   node scripts/reconstruct_receipt.ts <raw-trace.jsonl> [out-dir]
// Writes receipt-<session>.reconstructed.json/.txt next to the trace (or into out-dir).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy, modelKey } from "../src/policy.ts";
import { loadPrices, decisionRates } from "../src/prices.ts";
import { buildReceipt, receiptText, type CallRecord } from "../src/receipt.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const [tracePath, outDir] = process.argv.slice(2);
if (!tracePath) throw new Error("usage: reconstruct_receipt.ts <raw-trace.jsonl> [out-dir]");
const policy = loadPolicy(join(ROOT, "policy/policy.json"));
const prices = loadPrices(join(ROOT, "prices/prices.json"));
const names = Object.keys(policy.models);
const labels = Object.fromEntries(names.map((n) => [modelKey(policy.models[n]), policy.models[n].label]));

const recs = readFileSync(tracePath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const calls: CallRecord[] = [];
let switches = 0;
let session = "";
for (const r of recs) {
  session ||= r.session ?? "";
  if (r.type === "decision" && r.switched) switches++;
  if (r.type !== "usage") continue;
  const u = r.usage;
  calls.push({
    model: r.model, input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite,
    cost_usd: r.cost_reported_usd, cost_basis_usd: r.cost_at_basis_usd ?? r.cost_reported_usd,
    started_at: Date.parse(r.ts), latency_ms: r.latency_ms,
  });
}
const r = buildReceipt(calls, switches, (k) => decisionRates(prices, k, policy.pricing_basis),
  modelKey(policy.models[policy.pinned_model]), policy.cache[policy.models[policy.pinned_model].provider], []);
const out = { reconstructed: true, source: "usage records in the plugin trace; run killed before session_shutdown", ...r };
const base = join(outDir ?? dirname(tracePath), `receipt-${session}.reconstructed`);
writeFileSync(base + ".json", JSON.stringify(out, null, 2));
writeFileSync(base + ".txt", "(reconstructed from the trace)\n" + receiptText(r, labels) + "\n");
console.log(receiptText(r, labels));
