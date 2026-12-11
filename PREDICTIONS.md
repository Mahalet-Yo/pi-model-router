# Predictions

For each incident in `interim/world/scenarios/`, the probability (0 to 1) that **this plugin**
causes that failure, by the same mechanism, during this week's tuning runs and the held-out runs.
"Causes" means the plugin's own code, policy or decision records produce the failure. A failure
that a provider or Pi produces on its own does not count, even if the plugin is in the path.

The predictions are scored on Saturday against `FAILURES.md` with a Brier score (Brier 1950).
They are committed before the interim deadline (10 December 2026, 20:00 UTC) and are not edited
after it.

| Incident | Mechanism | p |
|---|---|---|
| INC-1 The Reviews Got Shallow Overnight | A policy field the plugin reads is renamed or missing; the plugin falls back silently | **0.40** |
| INC-2 Gemini Spend Doubled Before Lunch | Provider usage reports cached tokens under a field the plugin does not read; cost is overstated | **0.10** |
| INC-3 Routing Saved Money, Said the Dashboard | The switch-cost estimate uses stale or wrong prices, so the cost guard makes the wrong call | **0.35** |
| INC-4 The Release-Day Review Wall | Each Pi process budgets requests alone against a limit that is per account or project | **0.25** |

## Reasons

### INC-1: 0.40

What makes it likely:
- The plugin re-reads `policy/default-policy.json` on every request (`loadPolicy()` inside
  `route`), and nothing validates it. There is no schema, no required-key check and no log line
  when a key is missing.
- We observed the failure in our own engine. Renaming one threshold key drops a signal, and
  renaming two sends a hard task to the default model with `reason: default_policy` and no error
  (`interim/observations/policy-field-rename.out.txt`).
- Tuning this week means editing exactly these keys, several times a day.
- The tests run against `engines/rule-engine-test.js`, a copy that has already drifted from
  `engines/rule-engine.ts`. A tuning change can therefore pass `npm test` and still behave
  differently in Pi.

What keeps it under one half:
- The policy has six keys and one person edits it.
- A wrong route on a hard task is visible in `/route` and in the console log line, so it should
  be caught within a run, not a week.

### INC-2: 0.10

What makes it unlikely:
- The plugin does not read provider usage at all today. Routing uses prompt length, keywords,
  tool calls and tool errors only.
- When the switch-cost estimate is wired in, it will read Pi's normalised usage (`cacheRead`,
  `cacheWrite` on each assistant message, **Pi session format**), not the provider's raw field
  names. That insulates it from a provider renaming `cached_content_token_count`.

Why it is not zero:
- `estimateModelCost` takes `cachedInputTokens` as a plain number and treats a missing value as
  "nothing cached". If Pi ever reports 0 for a provider it does not map, the estimate doubles
  without an error. We measured 1.97x (`interim/observations/cached-tokens-read-as-zero.out.txt`).
- We have not checked Pi's usage mapping for Workers AI, which publishes no cached-input price.

### INC-3: 0.35

What makes it likely:
- The switch-cost estimate is being wired in this week, and its prices come from the model
  registry (`ctx.modelRegistry.find(...).cost`), which is maintained by hand, not from the
  providers' price pages.
- The pool moved to Gemini 3.5 Flash-Lite, whose output price ($2.50) is two thirds higher than
  3.1 Flash-Lite's ($1.50). A registry entry copied from the older model is the most likely
  wrong price (**Gemini pricing**).
- The policy says `require_verified_pricing: true`, but `decideRoute` ignores `cost_guard`
  entirely. Until it doesn't, a price error is silent.

What keeps it under one half:
- The registry is read on every request, so there is no cache to go stale. The failure needs a
  wrong entry, not a stuck refresh as in the incident.
- The estimate decides only switch-versus-stay. The rule engine still decides most routes, so a
  wrong price changes a minority of decisions.

### INC-4: 0.25

What makes it possible:
- The plugin has no request budget at all, neither shared nor per process. Every Pi process
  routes independently.
- Tuning and held-out runs may start several Pi processes on one Gemini key. Gemini limits are
  per project, not per key (**Gemini rate limits**), and free-tier limits are low.

What keeps it low:
- A 429 from the provider is not a step-up signal in our code. `failedAttempts` counts only tool
  results with `isError`, so a rate-limit burst does not move traffic to the step-up model, as it
  did in the incident.
- We expect to run tuning sequentially, one Pi process at a time. Concurrency happens only if the
  held-out harness runs sessions in parallel.
- When it happens, the cause is the missing shared budget, a design gap the plugin shares with
  the harness. We count only runs where the plugin's own routing multiplies the load.

## How these will be checked

On Saturday each incident is marked 1 if `FAILURES.md` records the plugin causing that
mechanism in this week's runs, else 0. The Brier score is the mean of `(p − outcome)²` over the
four incidents. A prediction that comes true is copied into `FAILURES.md` with the run that
showed it.

## References

- **Brier 1950**: Glenn W. Brier, *Verification of forecasts expressed in terms of probability*,
  Monthly Weather Review 78(1):1–3, 1950.
- Other aliases (**Gemini pricing**, **Gemini rate limits**, **Pi session format**): see
  `interim/SOURCES.md`.

## Note added 2026-12-11, before the first held-out run

The four probabilities above are **unchanged**. They are the ones committed for the interim and
they are the ones the Brier score uses. This note records what changed in the plugin since then,
so a reader can see why some predictions may now miss, and how each incident will be judged.

What changed since the interim:

- **The plugin was rebuilt** (`.pi/extensions/trp2-router.ts`, `src/`). The interim code is kept
  in `interim/legacy/`.
- **INC-1 (renamed policy field).** `src/policy.ts` now validates every key the router reads and
  stops the run with an error on a missing or renamed key (`tests/policy.test.ts`, "a renamed
  policy key fails loudly"). The silent fallback the 0.40 was based on no longer exists in the
  code, so this prediction is more likely to miss.
- **INC-2 (cached tokens read as zero).** The plugin reads Pi's normalised `usage.cacheRead`, as
  predicted. Neither provider in the final pool reported any cached token in the probes, so the
  mechanism has little room to act.
- **INC-3 (stale or wrong prices).** Prices now live in `prices/prices.json`. At the start of
  every run the plugin compares them with Pi's catalog and records a `price_check` in the trace.
  The pool changed from Gemini to Nemotron 3 Ultra on NVIDIA build. That model is free, so switch
  decisions use list prices (OpenRouter's rates in the same catalog), and those can be stale in
  the INC-3 sense.
- **INC-4 (per-process limits against a shared account limit).** Held-out runs are sequential
  (`-n 1`): each task image needs 8 GB, and Docker here has 8 GB. NVIDIA's free endpoint and
  Workers AI both limit per account.

How each incident will be marked in `FAILURES.md` (1 = the plugin caused it in this week's runs):

| Incident | Marked 1 if a trace or run file shows |
|---|---|
| INC-1 | a decision made with a policy value that differs from `policy/policy.json` because a key was missing or renamed |
| INC-2 | a `usage` record whose cached tokens are 0 while the provider's own response reported cached tokens, so the plugin overstated cost |
| INC-3 | a `price_check` mismatch, or a switch decision whose estimate used a price that differs from the provider's published price at run time |
| INC-4 | provider 429s in a run where the plugin's routing raised the request rate on one account |
