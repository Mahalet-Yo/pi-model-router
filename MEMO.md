**To:** VP of Engineering, Copperline
**From:** Mahlet, Platform AI
**Date:** 12 December 2026
**Re:** Should Copperline route Pi between a strong and a cheap model?

## Recommendation

**Do not turn on cost routing for this model pair. Run Pi on the strong model, Nemotron 3 Ultra,
and keep the routing plugin installed with routing set to stay on it.** The plugin's guard rails are
worth having: a policy that refuses to load if mistyped, floors for payments and auth code, a
decision trace and a cost receipt per task. The savings are not there, for two reasons we measured.

1. **Once its cache is warm, the strong model is cheaper per token than the cheap one.** NVIDIA
   cached 93 % of Nemotron's input tokens. A cached Nemotron token costs $0.06–0.10 per million
   at list price, against $0.20 for gpt-oss-20b, which gets no cache discount on Workers AI. Across
   the five held-out tasks the routed configuration made **0 switches** in 484 calls. It started on
   Nemotron, and every step-down was blocked: 32 times because the warm cache made staying cheaper,
   the rest because no code change had been made yet or the run showed trouble.
2. **The cheap model fails in ways that cost whole tasks.** gpt-oss-20b passed 0 of 5. It
   explained a fix instead of making it, stopped early on three tasks, and twice started a
   search of the whole disk that ran until the 50-minute limit. In tuning it asked a question
   that no one was there to answer.

## What we measured (five held-out SWE-rebench tasks, one attempt each)

| | Passed | Cost per passed task, list price | Paid |
|---|---|---|---|
| A: Nemotron only | 1/5 | $2.36 ($1.41 at today's OpenRouter price) | $0 (NVIDIA free tier) |
| B: gpt-oss-20b only | 0/5 | n/a | $0.09 |
| Best: routed | 1/5 | $2.04 ($1.22) | $0 |

Best and A used the same model on every call, so the difference between them is run-to-run
variation, not routing. Do not read Best's lower cost as a saving. Five tasks with one attempt each
cannot separate the two; that would take dozens of tasks with repeats.

**What routing saved and what it cost.** It saved $0, because it never switched. Its cost was the
plugin's own work, about 2 ms per decision at most, plus a trace file and a receipt per run. It
caused no failed tasks and changed no requests.

## What an engineer will see, and how to turn it off

Pi shows the model as `trp2/adaptive`. Typing `/route` explains the last decisions (which model,
which rule, the cost of staying against switching), `/route receipt` prints the cost receipt, and
every run ends with that receipt. Traces go to `TRP2_LOG_DIR`. To turn routing off, use any one of
these: `/route off` in a session, `TRP2_ROUTING=off` before starting Pi, or picking a real model
such as Nemotron with `--model`.

## What would change the answer

- **A cheap model that both caches and finishes tasks.** Routing then pays on long sessions after
  the strong model has made the change. The plugin already costs each switch against the cache it
  would lose, so it needs only a new pool and a re-run, not new code.
- **Delegated sub-tasks.** A fresh sub-agent has no cache to lose, so the cheap model is cheapest
  there. The plugin supports this; no held-out task used it.

## Risks to act on before scaling Pi

- **Price data.** Our switch decisions used a Nemotron list price from Pi's model catalog that was
  about 1.7× OpenRouter's current price, and our own check missed it because it compared the
  price with the catalog it came from. This is the stale-price failure we predicted in the interim
  (INC-3). Prices need an independent source before anyone trusts a savings dashboard.
- **Rate limits.** NVIDIA's free tier returned 429s to a single agent, and two agents on one account
  stopped each other. Each Pi process paces itself alone (interim incident INC-4). Shared CI use
  needs a shared request budget or a paid tier.

Details: RESULTS.md (numbers and excluded runs), FAILURES.md (what went wrong), POLICY.md (the
rules in plain words), KNOWN_GAPS.md.
