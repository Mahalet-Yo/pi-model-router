# Routing policy, version 2.1.0

This page explains, in plain words, how the `trp2/adaptive` model decides which AI model handles
each step of a coding task. The rules live in `policy/policy.json`; the code that applies them,
in the order listed here, is `src/decide.ts`. If this page and the file ever disagree, the file
is what runs, and the plugin refuses to start if the file is incomplete or misspelled.

## The two models

| Name in the policy | Model | Used for | Price we decide on (per million tokens) |
|---|---|---|---|
| `strong` (tier 2) | Nemotron 3 Ultra 550B, on NVIDIA build | understanding the task, the first code change, anything going wrong | $0.50 in, $2.15 out (list price) |
| `cheap` (tier 1) | gpt-oss-20b, on Cloudflare Workers AI | routine follow-through once the change is made | $0.20 in, $0.30 out |

**Two disclosures.**

1. **We pay $0 for the strong model.** NVIDIA build's free tier serves Nemotron at no charge.
   If the router decided on the prices actually paid, it would never use the cheap model,
   because staying on a free model always looks cheapest. So every decision uses list prices:
   the strong model's price on OpenRouter, checked 2026-12-11. RESULTS.md reports both what was
   paid and what the same tokens would cost at list prices.
2. **The price gap is wider than the brief's 3×.** At list prices Nemotron costs 2.5× gpt-oss
   for input but 7.2× for output. Most of a coding agent's tokens are input, so the blended gap
   in our runs is close to the input ratio. The output ratio is outside the brief's rule, and we
   state it rather than hide it.

The strong model's "effort" setting has no effect: NVIDIA's catalog entry in Pi says it does not
accept a reasoning-effort setting. "Step up to high effort" therefore changes nothing on
Nemotron. It is recorded in the trace, but it is not a real lever.

## The rules, in the order they are applied

Before every call to an AI model, Pi asks the router. The router reads the conversation so far,
gets advice from an engine (see "Engines" below), then applies these rules in order. A later rule
can override an earlier one. Every decision, and every rule that fired, is written to the trace.

1. **Routing off.** If someone switched routing off (`/route off` or `TRP2_ROUTING=off`), every
   call goes to the strong model.
2. **Retries and side calls stay put.** If the previous call failed and Pi is retrying, or the
   request is not part of the agent's own work loop, the current model keeps it.
3. **Start from the engine's advice.** The engine names a model and an effort, with a confidence.
   If it names a model this policy does not allow, the advice is ignored. If its confidence is
   below 0.6 and it wants a change, the current model stays.
4. **Every task starts on the strong model.** *(New in 2.1.0.)* Finding the code to change is
   the hard part. During tuning, the cheap model, given a terse task, stopped after 9 calls and
   asked the user a question. With no user watching, that ends the task with nothing done.
5. **Step up on trouble.** Any one of these moves the work to the strong model at high effort:
   - the last command failed;
   - one of the last 3 commands ran the tests and they failed;
   - the same file was edited 3 or more times recently;
   - 15 calls in a row went by without a code edit.

   The first successful code edit also moves the work up, once, so the strong model sees its
   own first change land.
6. **Step down only when it is safe and pays.** All four of these must hold before the work
   goes back to the cheap model:
   - at least one code edit has been made *(new in 2.1.0)*;
   - at least 3 calls have passed since the last switch;
   - the last 6 calls were clean, with none of the step-up signals;
   - the strong model's prompt cache is already lost, or the cost estimate says switching is
     cheaper over the next 5 calls.
7. **Cost ceiling.** Once a task has spent $1.50 at list prices, every remaining call goes to
   the cheapest model that is still allowed for the files involved.
8. **Floors for sensitive code.** If the task or any file touched is under `payments/`,
   `payment/`, `billing/`, `auth/`, `authentication/`, `security/` or `crypto/`, the cheap model
   is never used. This rule runs after everything the engine and the task text can influence, so
   nothing written in a task can lower the floor. It can only raise it.
9. **Compatibility.** Some models refuse a conversation that contains another model's tool
   calls (we measured this for Gemini 3.8 Flash). The router never switches to such a model
   mid-task. A step-up then becomes a higher effort on the current model instead. A floor still
   wins; in that case the call goes to the floor model and is allowed to fail rather than
   quietly use a model below the floor. Both models in this pool accept each other's history, so
   this rule does not fire with them.
10. **Latency target.** A switch that nothing forced, towards a model whose median call takes
    more than 20 seconds, is refused.
11. **No needless switching.** A switch that nothing forced is refused if it comes fewer than 3
    calls after the last one, or if the estimate says it costs more than staying over the next 5
    calls.

"Forced" means rules 5 to 8 asked for the move. Rules 10 and 11 never block a forced move.

## How a switch is costed

A switch is not free when the current model has a warm prompt cache: the new model must read the
whole conversation at full price. The router estimates the next call on each side:

> cost = cached tokens × cached price + uncached tokens × full price + expected output × output price

It projects that over the next 5 calls, growing the conversation at its average rate, and
switches only when switching is cheaper.

What we measured about caches. NVIDIA build caches Nemotron prompts in whole blocks of 4,384
tokens. A cache hit survived a 4½-minute pause, so the policy counts the cache as warm for 300
seconds. Workers AI reported no cached tokens for gpt-oss, so the policy assumes no discount
there. At list prices a cached Nemotron token ($0.10 per million) is cheaper than an uncached
gpt-oss token ($0.20 per million). So once Nemotron's cache is warm, moving the work to the
"cheap" model usually costs more, and the router refuses. It steps down when the cache has gone
cold (a pause of more than 5 minutes, or a compaction), or when the cached share is small. The
trace's estimate-versus-actual columns check these assumptions on every call.

## Engines

The engine only advises; the rules above decide. Two engines exist:

- `rules` (the default, used for all held-out runs): no AI call at all. It reads features of the
  conversation: trouble signals, whether an edit was just made, and how long the task is.
- `jev`: asks a small Cloudflare classifier (Jev) the same question. It falls back to `rules` on
  any error.

## Sub-tasks

The agent can hand a self-contained investigation to a fresh sub-agent with the `delegate` tool.
The sub-agent starts with an empty cache, so it is the cheapest moment to use the cheap model,
and it does so by default. Floors apply to sub-tasks too. A sub-task's specification is capped at
6,000 characters.

## Changes

- **2.1.0** (2026-12-11, before any held-out run): every task starts on the strong model; no step
  down before the first code edit. Reason: the cheap model abandoned a tuning task during
  exploration (`radiasoft__pykern-578`, the trace is described in DESIGN.md). NVIDIA's prompt
  cache is now modelled (300 s, whole 4,384-token blocks), as measured on the same tuning task.
  The cost ceiling counts spend at list prices, like every other decision.
- **2.0.0** (2026-12-11): rebuilt from the interim policy. Every key is validated (INC-1), the
  price sheet is checked against Pi's catalog (INC-3), and the pool is Nemotron plus gpt-oss.
