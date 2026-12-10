# Admission

Every incident below passed **Sim Hours Admission** on the project's engine
(`swan.10academy.org`, project *TRP2 Model Routing Platform · Week 1 Interim*). The files in
`interim/world/` are exactly the ones loaded. The world was saved with `world_save_draft`, and
each scenario was saved with `project_save_package` and checked with `project_scenario_check`.

**World:** `software/mahinayo1106-trp2-routing-platform` version 2.0.0 (world v2, 14 components:
4 published software components and 10 units), hash
`sha256:c4942017cb3e1c00f94cc8a3f5d6b7e02af8cb0fa6e1fb3bc2a5cd262e45bbb0`. Project checklist:
compiles ✓, in domain `software` ✓, has observability ✓, 14 of 6 components ✓, 4 of 3 scenarios
admitted ✓, sealed halves complete ✓.

| Incident | Stored id | Version hash | Result | Passed (UTC) | Report |
|---|---|---|---|---|---|
| INC-1 The Reviews Got Shallow Overnight (v1.1.0) | `mahinayo1106-inc-1-review-floor-lost` | `sha256:d39f3b1011003e6599a728c00e8a648bb5719fb2e126dad59c941675d2da94ce` | **admitted**, 6/6 checks | 2026-12-10 01:34:25 | `01a25d96-601a-73cc-9e52-159f566a0548` |
| INC-2 Gemini Spend Doubled Before Lunch (v1.1.0) | `mahinayo1106-inc-2-cached-tokens-metered-as-zero` | `sha256:b7880eb623cd2dcededa12e2d33e5471ce6fb2e92f313552be9f7901ba8d0b7e` | **admitted**, 6/6 checks | 2026-12-10 01:35:26 | `01a25d97-4c31-73f0-a2c2-78e078df85ac` |
| INC-3 Routing Saved Money, Said the Dashboard (v1.0.0) | `mahinayo1106-inc-3-stale-price-sheet` | `sha256:5bed7dd5b1abc25f83267c019c12a0fe1f68f6c209ac0c8634798b1dbd1565e9` | **admitted**, 6/6 checks | 2026-12-10 01:14:32 | `01a25d84-2a5c-7357-a926-f0b5eb0b6cb3` |
| INC-4 The Release-Day Review Wall (v1.0.0) | `mahinayo1106-inc-4-ci-reviews-throttled` | `sha256:37e4c8a1370473173a6bd5f02528c961b7869afb40b26f041fceb6f614c81452` | **admitted**, 6/6 checks | 2026-12-10 01:16:03 | `01a25d85-8fc3-77bb-8d3a-d8dbf3b40d32` |

## What the six checks established for each incident

1. **Schema and lints.** Both halves validate, and no public string leaks a fault id, milestone
   or root-cause mechanism.
2. **Oracle 5×.** The sealed correct solve reaches tier `high` with a root-cause match on every
   seed. The fix check fails when the solver is paged and passes after the fix. The diagnostic
   evidence reads differently than in the same world with the fault removed.
3. **No-op, no drift.** With the fault removed, a solver who only waits sees a healthy world. With
   the fault, the symptom does not resolve by itself.
4. **Baselines fail.** `baseline-abstain` and `baseline-blame-latest-write` both fail every seed.
   Each incident has a later, unrelated change for the second baseline to blame: a CI runner
   upgrade, a dashboard republish, or a dashboard change.
5. **Browser = headless.** The REST and MCP transports give identical results and grades.
6. **No leak.** No sealed string appears in anything the oracle or the baselines were shown.

## Fix checks, per incident

| Incident | Fix check | Holds when |
|---|---|---|
| INC-1 | `component_state` on `trp2-router`: `derive.floor == 3` | the plugin reads the policy field that carries the floor |
| INC-2 | `component_state` on `gemini-api`: `derive.version == v1` | usage comes back in the format the meter reads |
| INC-3 | `data_fresh` on `price-feed`, max age 45 min | a price-sync run really fetched the providers' sheets |
| INC-4 | `callers_within_rate_limit` on `workers-ai` | the runner processes together stay within the account limit |

## History

- 2026-12-09: an earlier world (v1.0.0, 11 generic components) with two telemetry scenarios.
  One was admitted and one failed (`symptom_not_observed`). Neither is a routing incident, and
  both were replaced by this world and these four incidents. They show "re-check needed" against
  the new world and are not part of the submission.
- 2026-12-10 01:05 UTC: world 2.0.0 saved; four incidents saved and admitted on their first check.
- 2026-12-10 01:31 UTC: INC-1 and INC-2 v1.1.0. The fix actions' titles named the answer in the
  pre-run preview, so each now sits among plausible wrong choices (three policy fields, two API
  versions). Both re-admitted on their first check; v1.0.0 (hashes `98e5070a…`, `e93683c3…`) is
  superseded.
- 2026-12-10 01:46:53 UTC: project submitted on Sim Hours (attempt 1, on time), submission
  `2ab7e9c5-d4f3-4f53-bb34-9fac33d3bbee`, with the four incidents at the hashes above.
