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
| INC-1 The Reviews Got Shallow Overnight (v1.2.0) | `mahinayo1106-inc-1-review-floor-lost` | `sha256:5177fb92e2c70316997dcacb3ae83c1d134c6b7454cf51db835decb864eeaf03` | **admitted**, 6/6 checks | 2026-12-10 02:03:13 | `01a25db0-be28-7099-85a3-d4066681581b` |
| INC-2 Gemini Spend Doubled Before Lunch (v1.2.0) | `mahinayo1106-inc-2-cached-tokens-metered-as-zero` | `sha256:c25195b0f7a1507830e4d5f3ec294f3f3393c559e97e32855608fd50d0545299` | **admitted**, 6/6 checks | 2026-12-10 02:04:40 | `01a25db2-0fe8-7783-a007-f49abbb33cd1` |
| INC-3 Routing Saved Money, Said the Dashboard (v1.1.0) | `mahinayo1106-inc-3-stale-price-sheet` | `sha256:4459a48238785c40781487ab8165925f1a7efa524d66e3a54db39e8099291f6d` | **admitted**, 6/6 checks | 2026-12-10 02:07:20 | `01a25db4-809d-7569-92a3-1f4d0d16d38c` |
| INC-4 The Release-Day Review Wall (v1.1.0) | `mahinayo1106-inc-4-ci-reviews-throttled` | `sha256:984b070384c223de73c3bb837ca10cc40328edd6f15a9128b729bd38c6755f8d` | **admitted**, 6/6 checks | 2026-12-10 02:00:59 | `01a25dae-b063-77b2-ad07-400cab0c2784` |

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
- 2026-12-10 01:48 UTC: the Sim Hours AI grade of attempt 1 was 54 (realism 50, sealed half 60). Its
  feedback asked for cited provider behaviour, concrete numbers, non-linear trails and a visible
  lure toward the unsafe move.
- 2026-12-10 02:00 to 02:07 UTC: INC-1 v1.2.0, INC-2 v1.2.0, INC-3 v1.1.0 and INC-4 v1.1.0 add
  documentation excerpts with sources (Cloudflare limits, Google caching and pricing, Pi docs), real
  plugin log lines and numeric tables, a second decoy each, a person pushing the unsafe move, and
  multi-step fixes. All four re-admitted on their first check.
