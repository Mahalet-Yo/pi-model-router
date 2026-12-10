# Admission

Every incident below passed **Sim Hours Admission** on the project's engine
(`swan.10academy.org`, project *TRP2 Model Routing Platform · Week 1 Interim*). The files in
`interim/world/` are exactly the ones loaded. The world was saved with `world_save_draft`, and
each scenario was saved with `project_save_package` and checked with `project_scenario_check`.

**World:** `software/mahinayo1106-trp2-routing-platform` version 2.1.0 (world v2, 14 components:
4 published software components and 10 units), hash
`sha256:586fb3348b38a3f439c99c6cb733f9c7b8f0f5ba2d1c5dd70e9ca3e8e3ed59d0`. Project checklist:
compiles ✓, in domain `software` ✓, has observability ✓, 14 of 6 components ✓, 4 of 3 scenarios
admitted ✓, sealed halves complete ✓.

| Incident | Stored id | Version hash | Result | Passed (UTC) | Report |
|---|---|---|---|---|---|
| INC-1 The Reviews Got Shallow Overnight (v1.3.0) | `mahinayo1106-inc-1-review-floor-lost` | `sha256:24e65c787eebd9c0a5e1e4d10b4a1a700a04fa59ffec2a548c61cff2f55efdd9` | **admitted**, 6/6 checks | 2026-12-10 02:33:25 | `01a25dcc-6116-74fb-9776-bd07f6f3aeb4` |
| INC-2 Gemini Spend Doubled Before Lunch (v1.3.0) | `mahinayo1106-inc-2-cached-tokens-metered-as-zero` | `sha256:bd744d957f46b3326dd1de535b8f5784dfe52d8dc57b5359d8e3bf6eb1de0d09` | **admitted**, 6/6 checks | 2026-12-10 02:35:55 | `01a25dce-ac8e-73b7-b639-9da0e1a9b7b5` |
| INC-3 Routing Saved Money, Said the Dashboard (v1.2.0) | `mahinayo1106-inc-3-stale-price-sheet` | `sha256:7ac869cf630460ccc1e6fba023a754d2b84e8177611e45e28927492961d98b30` | **admitted**, 6/6 checks | 2026-12-10 02:36:04 | `01a25dce-cfcf-778c-b1d3-79435ca87cac` |
| INC-4 The Release-Day Review Wall (v1.2.0) | `mahinayo1106-inc-4-ci-reviews-throttled` | `sha256:9f67941bea35c51230e51b42f3772c99217b6c275d421f69723c3b0137b1b3d3` | **admitted**, 6/6 checks | 2026-12-10 02:28:50 | `01a25dc8-314f-779f-8fcc-5617cffb2e37` |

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
- 2026-12-10 02:20 to 02:36 UTC: world 2.1.0 replaces placeholder model names with models on Google's
  pricing page (gemini-3.8-flash, gemini-3.1-pro-preview) and their published prices; INC-2 quotes
  Google's API-versions page (v1 stable, v1beta changing) to tie the pin to documented behaviour. All
  four re-pinned to 2.1.0 and re-admitted on their first check.
- 2026-12-10 02:37:55 UTC: project submitted on Sim Hours, attempt 2 of 2, submission
  `157587d6-4c6f-4325-8724-3e85ac03c6fe`, world `sha256:586fb334…`, the four incident versions above.
