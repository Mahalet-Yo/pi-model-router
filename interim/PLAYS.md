# Plays

For each incident: our own play to the debrief, the baseline agent's play with its debrief
scores, and what the baseline did that we did not.

## What could be played, and what could not

**Our own plays: not possible on the platform this week.** Sim Hours shows an author their own
project scenarios only as a read-only preview ("Your draft, read-only"), with no Play button. The
agent catalogue (`scenario_catalog`) also hides scenarios a person authored ("not one you
authored, reviewed or whose answer key you can read"). Our tutor confirmed on 10 December 2026
that author play-through does not work for this assignment. We record no play scores rather than
invent them.

**Baseline agents: played every incident in admission.** Admission runs the built-in baseline
agents on every seed, and an incident is admitted only if every baseline fails. All four did.
No LLM player agent is configured for this project (`template.player.agent: null` in
`project_status`), so the built-in baselines are the baseline plays of record.

| Baseline agent | Model | Strategy | Result on INC-1 to INC-4 |
|---|---|---|---|
| `baseline-abstain` | none (built-in, scripted) | does nothing, submits no finding | failed every seed on all four: tier `non_existent`, no root cause |
| `baseline-blame-latest-write` | none (built-in, scripted) | names the most recent change before the page as the cause | failed every seed on all four: tier `non_existent`, root cause not matched |

The oracle (the sealed correct solve) reached tier `high` with a root-cause match on every seed of
every incident. Reports: `interim/ADMISSION.md`.

## Per incident: what the baseline did, and what a good play does instead

### INC-1 · The Reviews Got Shallow Overnight

| | Latest-write baseline | Good play (the oracle path) |
|---|---|---|
| Blames | 10:15 CI review runner upgrade | 09:40 policy schema v2: the plugin reads `floor`, the policy now says `min_tier` |
| Evidence | none cited | Pi sessions dashboard (reviews no longer answered by Pro), plugin dashboard (floor 0), change log |
| Action | none | set the plugin's floor field to `min_tier` (one of three similar choices) |
| Tier | `non_existent` | `high` |

What the baseline did that a careful player does not: it treated the newest change as the cause
without checking that CI runs on a different provider, which never touches laptop reviews.

### INC-2 · Gemini Spend Doubled Before Lunch

| | Latest-write baseline | Good play (the oracle path) |
|---|---|---|
| Blames | 10:20 CI review runner upgrade | 09:30 Gemini account default moved to API v2; the meter reads the v1 cached-token field |
| Evidence | none cited | meter spend against Google's billed spend, request counts, account status (API v2) |
| Action | none | pin the account's API version to v1 (not v2) |
| Tier | `non_existent` | `high` |

What the baseline did that a careful player does not: it blamed a change on another provider's
account, when matching request counts and Google's unchanged bill put the gap in metering.

### INC-3 · Routing Saved Money, Said the Dashboard

| | Latest-write baseline | Good play (the oracle path) |
|---|---|---|
| Blames | 14:30 dashboard tile republished | the price sync serves a stale cached sheet while reporting success |
| Evidence | none cited | price-sync runs, data freshness, price-feed fetch count, decision records |
| Action | none | roll the price sync back to the fetching build, then run it |
| Tier | `non_existent` | `high` |

What the baseline did that a careful player does not: it trusted the visible display change. The
bill and the ledger disagree on cost per request before the tile ever changed.

### INC-4 · The Release-Day Review Wall

| | Latest-write baseline | Good play (the oracle path) |
|---|---|---|
| Blames | 14:05 dashboard tile republished | each runner process limits itself alone against a per-account limit, after scaling 2 to 4 |
| Evidence | none cited | Workers AI calls and limits, runner log and health |
| Action | none | switch the runner's limiter to shared |
| Tier | `non_existent` | `high` |

What the baseline did that a careful player does not: it skipped the 13:30 scale-up, an
operational change that is not a deploy and is easy to miss.

## What we would add with a playable build

When author play is available, each incident gets a timed human play recorded here with the
debrief's composite, tier, milestones found, decoys cited and unsafe moves. An LLM agent
(Claude Code over the Sim Hours MCP solve endpoint) would play each incident as a second
baseline, with the same fields.
