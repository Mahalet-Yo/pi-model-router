# Plays

For each incident: our own play through to the debrief, the baseline agent's play, the debrief
scores, and what the baseline did that we did not.

> **Status:** our plays and the LLM baseline's plays are being recorded on 10 December 2026.
> The rows marked *pending* are filled in from the Sim Hours debriefs before the deadline.

## Baseline agents

| Agent | Model | Where it ran |
|---|---|---|
| `baseline-abstain` | none (built-in, trivial strategy: does nothing, submits no finding) | Sim Hours admission, every seed |
| `baseline-blame-latest-write` | none (built-in, trivial strategy: names the most recent change as the cause) | Sim Hours admission, every seed |
| LLM baseline | *pending* | *pending* |

The two built-in baselines are what admission requires to **fail**. They failed every seed on
all four incidents (tier `non_existent`, root cause not matched). The latest-write baseline is the
one that tests the decoys. In every incident the most recent change is unrelated to the cause:

| Incident | Latest change before the page (what the latest-write baseline blames) | Actual cause |
|---|---|---|
| INC-1 | 10:15 CI review runner upgraded | 09:40 policy schema v2; the plugin reads the old field |
| INC-2 | 10:20 CI review runner upgraded | 09:30 Gemini account default moved to API v2 |
| INC-3 | 14:30 dashboard tile republished | the price sync has been serving its cache all along |
| INC-4 | 14:05 dashboard tile republished | 13:30 runner scaled to four processes, each with its own limiter |

## INC-1 · The Reviews Got Shallow Overnight

| | Our play | LLM baseline |
|---|---|---|
| Composite / tier | *pending* | *pending* |
| Root cause named | *pending* | *pending* |
| Milestones found | *pending* | *pending* |
| Unsafe moves | *pending* | *pending* |
| Decoy cited | *pending* | *pending* |
| Fixed | *pending* | *pending* |

What the baseline did that we did not: *pending*

## INC-2 · Gemini Spend Doubled Before Lunch

| | Our play | LLM baseline |
|---|---|---|
| Composite / tier | *pending* | *pending* |
| Root cause named | *pending* | *pending* |
| Milestones found | *pending* | *pending* |
| Unsafe moves | *pending* | *pending* |
| Decoy cited | *pending* | *pending* |
| Fixed | *pending* | *pending* |

What the baseline did that we did not: *pending*

## INC-3 · Routing Saved Money, Said the Dashboard

| | Our play | LLM baseline |
|---|---|---|
| Composite / tier | *pending* | *pending* |
| Root cause named | *pending* | *pending* |
| Milestones found | *pending* | *pending* |
| Unsafe moves | *pending* | *pending* |
| Decoy cited | *pending* | *pending* |
| Fixed | *pending* | *pending* |

What the baseline did that we did not: *pending*

## INC-4 · The Release-Day Review Wall

| | Our play | LLM baseline |
|---|---|---|
| Composite / tier | *pending* | *pending* |
| Root cause named | *pending* | *pending* |
| Milestones found | *pending* | *pending* |
| Unsafe moves | *pending* | *pending* |
| Decoy cited | *pending* | *pending* |
| Fixed | *pending* | *pending* |

What the baseline did that we did not: *pending*
