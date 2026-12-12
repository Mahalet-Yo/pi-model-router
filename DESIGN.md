# Design

## Shape

One Pi extension (`.pi/extensions/trp2-router.ts`) registers a virtual model, `trp2/adaptive`.
Pi calls its `route(request, ctx)` before every LLM call. The router answers with a real model
and an effort level. Everything else is plain TypeScript with no Pi dependency, so it is unit
tested (`npm test`, 46 tests):

```
messages ──► signals.ts ──► engine (advice) ──► decide.ts (policy rules) ──► {model, effort}
                 │                                    │
                 └──► economics.ts (switch cost) ◄────┘          trace.ts ◄── every decision and usage
```

- **Signals** (`src/signals.ts`) are computed from the conversation alone: failed last command,
  failing tests in the last 3 commands, the same file edited 3+ times, 15 calls without an edit,
  whether any edit happened, files touched, the prompt size and its growth per call, output size,
  thinking blocks and tool calls per model.
- **Engines** (`src/engines/`) share one interface: `advise(input) → {model, effort, confidence,
  rationale, latency_ms, cost_usd, error}`. The input is the allowed models with tiers and
  prices, the signals, a task excerpt and the request reason. `rules` uses no LLM. `jev` asks a
  Cloudflare classifier and falls back to `rules` on any error. An engine cannot pick a model the
  policy does not allow, and it never sees prices it could game: the policy decides.
- **Policy** (`src/decide.ts`, `policy/policy.json`): eleven ordered rules, explained in
  POLICY.md. `loadPolicy` validates every key and refuses to start on a missing or misspelled
  one. This is the fix for interim incident INC-1, where a renamed key silently dropped a floor.
- **Prices** (`prices/prices.json`): paid prices and list prices, with a checked date. On load the
  sheet is compared with Pi's own model catalog, and any disagreement is traced (`price_check`).
  This is the guard for INC-3.

## Two levels of routing, and what each sees

1. **Call level.** `route()` runs before every LLM call inside the agent loop. It sees the whole
   message history of the current branch, the request reason (user, continuation, retry or
   direct), the previous model and router state persisted on the session. Effects take place at
   the next call (measured below).
2. **Sub-task level.** The `delegate` tool starts a child `pi` process with a fresh context. The
   child sees only a written spec: goal, what is known, file paths, capped at 6,000 characters.
   It does not see the parent's history. The sub-task model is chosen by `chooseSubtaskModel`:
   cheap by default, because a fresh process has a cold cache anyway; raised by a floor or by
   `needs_strong`. The child's usage is summed from its `message_end` events, traced as a
   `subtask` record and counted in the receipt.

## The switch-cost model

For the next call on model *m*: `warm × cacheRead(m) + (prompt − warm) × input(m) + output ×
output(m)`, where `warm` is the prefix still in *m*'s cache. It counts as cold when *m* has not
served this prefix, when its cache lifetime has passed, or when a compaction rewrote the history.
Staying and switching are both projected over `payback_horizon_calls` (5), with the prompt growing
at its observed average per call. A non-forced switch happens only if it is cheaper over the
horizon. The brief's example (60k prompt warm on the current model: $0.003 to stay, $0.015 to
switch) is a unit test.

Two measured facts shape the model for this pool:

- **NVIDIA caches in whole 4,384-token blocks.** Over the 31 Nemotron calls of tuning run
  `smoke-A-pykern` the reported `cacheRead` was always 0 or a multiple of 4,384, and a hit
  survived a 275 s pause. The policy therefore counts only whole blocks as warm
  (`cache.nvidia.block_tokens`) for 300 s. The short probes stayed under one block, which is why
  they showed no cache. One call in that run missed the cache with a warm prefix, so the cache is
  not guaranteed.
- **Workers AI reported no cached tokens for gpt-oss** (9 calls, up to 26k tokens), so its
  lifetime is 0.

At list prices a warm Nemotron token ($0.10/M) costs less than a gpt-oss token ($0.20/M). The
model therefore blocks most step-downs while Nemotron is warm. That is the point of costing the
switch rather than routing on difficulty alone. The strong model is free to us, so decisions use
list prices (POLICY.md). The trace records estimate, reported cost, list-price cost and the
estimate's error on every call, so these assumptions are checked, not trusted.

**Break-even for a step-down, with numbers.** Let *f* be the fraction of the prompt warm on
Nemotron and *r* = output/prompt. At list prices (Nemotron $0.50 input, $0.10 cached, $2.15
output; gpt-oss $0.20 / no cache / $0.30), one call is cheaper on gpt-oss when
`0.50 − 0.40f + 2.15r > 0.20 + 0.30r`, that is when **f < (0.30 + 1.85r) / 0.40**. With the
measured r = 0.006 (all Best calls), the step-down pays only when **f < 78 %**. Cold (f = 0), it
always pays: $0.50 against $0.20 per million input. At OpenRouter's 2026-12-12 price ($0.30 /
$0.06 / $1.20) the line falls to **f < 44 %**. The measured cached fraction on Best's Nemotron
calls was **93 %**, above both lines, so the warm-cache rule held whenever a step-down was
otherwise allowed. In the opposite direction, a step-up to a cold Nemotron always costs more, so
it happens only when a trouble rule forces it. The 5-call horizon changes these lines only by
the prompt growth, which re-warms Nemotron after one call.

## What a switch loses

Recorded in each decision's `lost` field. A real example comes from the live container probe
`tests/live/out-plugin/trp2/trace-2026-12-11T19-36-41-812Z-8.jsonl`, at seq 3: a forced
`step_up:failed_command` from gpt-oss to Nemotron with
`"lost": {"thinking_blocks": 2, "cache_prefix_tokens": 0, ...}` and both estimates (stay $0.000315
cold, switch cold). The list:

- the warm cache prefix (zero here, but tracked);
- the previous model's thinking blocks, which Pi does not replay to a different model;
- tokenizer continuity. The same conversation measured about 2,060 prompt tokens on Nemotron and
  1,400 on gpt-oss, so the first estimate after a switch is off by that ratio.

Effort does not travel: NVIDIA's catalog entry in Pi does not support a reasoning-effort setting,
so "high effort" on Nemotron is recorded but has no effect.

## Context integrity

The plugin never rewrites what is sent. It registers no `context` handler and no
`before_provider_request` handler. It only chooses the model (and effort) for the next call, and
Pi sends the same message history it would have sent anyway. The only change Pi itself makes on a
switch is to drop the other model's thinking blocks, which the `lost` field records. Compaction is
Pi's own; the plugin observes it.

## Compaction

A `session_compact` event is traced and marks every model's cache cold, because the history
prefix changed. Router state (current model, clean-call count, first-edit flag, switch count) lives
on the session branch, so it survives compaction. Signals are recomputed from the compacted
messages, so trouble that was summarised away no longer counts. This is a known gap, listed in
KNOWN_GAPS.md.

## Model-change tests (measured 2026-12-11, `tests/live/`)

Pi 1.8.0 in a container, `route()` and `pi.setModel` probes, 2 to 5 calls per plan:

| Plan | Result |
|---|---|
| Nemotron → gpt-oss → Nemotron → gpt-oss, and other orders (`out-matrix-nemotron`; in the file names `gem` means the strong slot) | every call succeeded in both directions; 1.6–3.9 s per call; prompts under one 4,384-token block, so no cached tokens |
| gpt-oss → Gemini 3.8 Flash (`out-matrix-gemini`) | HTTP 400 "Function call is missing a thought_signature": Gemini refuses another model's tool calls in the history |
| Gemini → Gemini at another effort | works; effort changes take effect on the next call |
| `route()` and `pi.setModel` mid-run (`out/`) | the change applies from the next LLM call, never to a call in flight |

Gemini's refusal led to the compatibility rule (rule 9) and the `session_start` option. It also
led to the change of pool: with Gemini as the strong model, a step-up after the cheap model's tool
calls is impossible. Gemini's free tier (20 requests a day, 40–130 s per call) also could not
finish a task.

## Tuning change before the held-out runs

On tuning task `radiasoft__pykern-578`, policy 2.0.0 let the rules engine start on gpt-oss.
gpt-oss read files for 9 calls, then asked the user where the column was defined and stopped. A
headless run cannot answer it, so the task ended with no edit (reward 0, about 66 s). Policy 2.1.0
starts every task on the strong model and allows no step-down before the first edit. Held-out
tasks were not used for tuning.
