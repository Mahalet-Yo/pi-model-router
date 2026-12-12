# Claims

Each claim this project makes, the evidence for it, and how strong that evidence is.
**Measured** = we ran it and the file shows it. **Tested** = a unit test pins the behaviour.
**Estimated** = computed, not observed. **Not shown** = we claim it only as a design intent.

| # | Claim | Evidence | Strength |
|---|---|---|---|
| 1 | The plugin loads in Pi 1.8.0 inside a Harbor task container, decides every LLM call, and writes one trace record per decision. | `traces/<task>.jsonl` for every Best run; `plugin_loaded` record with plugin 1.1.0, policy 2.1.0 | Measured |
| 2 | A model change made by `route()` takes effect at the next LLM call, never in flight. | `tests/live/out/` (route and setModel probes) | Measured |
| 3 | Nemotron (NVIDIA) and gpt-oss-20b (Workers AI) accept each other's tool calls in both directions. | `tests/live/out-matrix-nemotron/` | Measured (short probes) |
| 4 | Gemini 3.8 Flash refuses a history containing another model's tool calls (HTTP 400, missing `thought_signature`). | `tests/live/out-matrix-gemini/` | Measured |
| 5 | NVIDIA caches Nemotron prompts in whole 4,384-token blocks, for at least 275 s. | tuning run `smoke-A-pykern`; all 628 Nemotron calls that returned usage in `runs/A` and `runs/Best` (913 including error replies, which carry no tokens) report `cacheRead` as a multiple of 4,384 | Measured; the lifetime is a lower bound |
| 6 | Workers AI gave no cache discount for gpt-oss-20b in our runs. | every `runs/B/*/summary.json`: `cacheRead` 0 | Measured |
| 7 | A renamed or missing policy key stops the plugin with an error instead of silently changing routing. | `tests/policy.test.ts` | Tested |
| 8 | Nothing in the task text can lower a floor for sensitive paths. | rule order in `src/decide.ts`; `tests/policy.test.ts` | Tested; no held-out task touched a floor path |
| 9 | The switch-cost model reproduces the brief's example (60k warm prompt: $0.003 to stay, $0.015 to switch). | `tests/economics.test.ts` | Tested |
| 10 | With Nemotron's cache warm, stepping down to gpt-oss does not pay at list prices, and the router refuses it. | `tests/policy.test.ts`; 32 `step_down_blocked:cache_warm_and_switch_does_not_pay` decisions in the Best traces | Tested and measured |
| 11 | Starting on the strong model avoids the cheap model abandoning a task during exploration. | one tuning task: policy 2.0.0 failed (gpt-oss asked a question), 2.1.0 passed | Measured on **one** task; not shown in general |
| 12 | The switch-cost estimate is close to the actual cost. | 323 Best calls: median absolute error 6.2 %; total 6.8 % high (RESULTS.md) | Measured |
| 13 | Best saves money against A. | Best $2.04 against A $2.36 at list prices | **Not shown.** Best never switched (0 switches, 484 calls), so the difference is run-to-run variation of the same model, not routing. |
| 14 | The receipt's "pinned to A" figure is an estimate. | labelled "ESTIMATE, not a measurement" in every receipt | Estimated, by design |
| 15 | The price sheet matches the providers' published prices. | — | **False for Nemotron's list price** (FAILURES.md, INC-3) |
| 16 | Routing quality of the `jev` engine. | — | Not shown: no held-out run used it |

## What we do not claim

- That any difference in pass rate between A, B and Best is real. One attempt per task, five
  tasks.
- That the wall-clock times describe a normal machine. The tasks ran under x86 emulation on an
  ARM laptop.
- That the dollar figures are what we paid. We paid $0 for Nemotron (NVIDIA free tier) and a few
  cents for gpt-oss. List-price figures are what the same tokens would cost on a paid endpoint.
