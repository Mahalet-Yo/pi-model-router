# Known gaps

What this plugin does not do, or does not do well, as of policy 2.1.0 and plugin 1.1.0.

## Evidence

- **One run per task per configuration.** Five tasks, one attempt each. A pass or fail on one
  task can be luck, and none of the differences in RESULTS.md is statistically significant.
- **Wall-clock times are inflated and noisy.** The task images are x86_64 and ran under emulation
  on an ARM laptop. Installing Pi alone took 3 to 13 minutes per run. Per-call LLM latency is
  measured on the provider side and is not affected; wall-clock per task is.
- **Run conditions changed during the held-out batch.** Pi's retry setting (10 retries from 5 s,
  instead of 3 from 2 s) and the prebuilt Pi bundle were introduced on 2026-12-12 at about 10:00
  UTC, after rate limits and setup failures. They apply to every run redone after that, and to
  A, B and Best alike. Runs kept from before (A, B and Best on hermes-webui; B on pyinfra, copier
  and ytmusicapi) used the defaults. None of those hit a 429, so the retry setting would not have
  changed them. RESULTS.md lists every excluded run and why.
- **NVIDIA's free tier rate-limits a single fast agent.** Runs on Nemotron hit 429s even alone. The
  longer retries absorb them, but they add wall-clock time, and a provider that limited harder
  would stop the agent. The plugin has no request pacing of its own.
- **The `jev` engine was not used in any held-out run.** All Best runs used the `rules` engine.
  The Jev engine is unit-tested for its fallback only, so its routing quality is unmeasured.
- **The `delegate` tool (sub-task routing) is only exercised if the agent chooses to call it.**
  Its spawn path is the same as in Pi's sub-agent example. No held-out run used it, so it is
  untested on real tasks.

- **A run stopped by Harbor's time limit has no receipt.** Harbor kills Pi at 50 minutes, before
  the plugin's end-of-run handler writes the receipt (Best on copier and fusesoc). The decision
  trace is complete, and `summary.json` is computed from Pi's session file, so RESULTS.md is not
  affected. For those two runs, `scripts/reconstruct_receipt.ts` rebuilt the receipt from the
  trace's usage records with the plugin's own `buildReceipt`. The files are named
  `receipt-*.reconstructed.{json,txt}` and are marked `"reconstructed": true`. A check against
  hermes-webui, which has a real receipt, gives identical output, and both reconstructed totals
  match `summary.json` ($0.2089 and $0.2936 at list prices). The plugin still does not write
  the receipt incrementally, so a killed run outside Harbor has the same gap.

## Cost model

- **NVIDIA's cache is modelled from one tuning run.** 31 calls showed whole 4,384-token blocks
  and a hit after 275 s. One call in that run missed the cache with a warm prefix. The 300 s
  lifetime is a lower bound we observed, not a published figure.
- **Estimates drift after a switch.** Nemotron and gpt-oss count tokens differently (about 2,060
  vs 1,400 for the same conversation in our probes). The prompt estimate is taken from the last
  reported usage, which belongs to the previous model, so the first estimate after a switch is off
  by that ratio. The trace records the error (`estimate_error_usd`) but does not correct for it.
- **First-call output is a guess.** With no history, the output estimate uses a fixed default.
- **List prices, not paid prices, drive decisions.** We pay $0 for Nemotron. The router
  optimises a bill we do not receive, on purpose (POLICY.md), but our real bill would be lower
  with routing off.
- **The list-price ratio breaks the brief's 3× rule for output** (7.2×; 2.5× for input).

## Routing

- **Reasoning effort has no effect on Nemotron.** Pi's NVIDIA catalog entry does not support an
  effort setting, so "step up to high effort" is recorded but changes nothing on the strong model.
- **Thinking blocks are dropped on a switch.** Pi does not replay one model's thinking to another.
  We record how many blocks are lost, not what the loss costs in quality.
- **Signals after compaction.** Signals are recomputed from the compacted conversation, so
  trouble that was summarised away no longer counts toward a step-up. No held-out run needed
  compaction (see RESULTS.md), so this is untested on real tasks.
- **No shared rate budget.** Each Pi process routes alone. Running several tasks in parallel on
  one NVIDIA or Workers AI account could hit account limits (interim incident INC-4). Our runs
  were sequential.
- **A provider that refuses other models' tool calls** (Gemini, measured) can only be the model
  a session starts on. The compatibility rule prevents the failure; it does not make such a model
  usable mid-session.
- **The cheap model can end a task by asking a question.** In a headless run that ends the
  task. Policy 2.1.0 keeps the cheap model away until the first edit, but it can still do this
  after a step-down.

## Engineering

- **The extension cannot be type-checked against Pi on the host.** Its only Pi import is a type.
  We check it with unit tests of everything below it, a host load with a stub Pi object, and the
  live container runs.
- **Harbor adapter.** It overrides Harbor's Pi install step (the nvm git clone failed under
  emulation). A newer Harbor could change the base class and break it.
