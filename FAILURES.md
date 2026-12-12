# Failures

What went wrong this week, matched against the four interim incidents and scored against
`PREDICTIONS.md`. Then everything else that failed, whether the plugin, the models or our
infrastructure caused it. Every entry names the run or file that shows it.

## The four predicted incidents

Marked by the criteria committed in `PREDICTIONS.md` before the first held-out run: 1 if a trace or
run file shows the plugin causing that mechanism this week, else 0.

| Incident | p | Outcome | Evidence |
|---|---|---|---|
| INC-1 Renamed or missing policy field, silent fallback | 0.40 | **0** | The policy is validated on load (`src/policy.ts`). Every Best trace's `plugin_loaded` record shows policy 2.1.0 loaded without error. No decision used a value that differs from `policy/policy.json`. |
| INC-2 Cached tokens read as zero, cost overstated | 0.10 | **0** | Every `usage` record carries Pi's `cacheRead`. NVIDIA's cached tokens appear in every Nemotron run (cache hit rate 90–96 % per held-out run, 73 % in tuning). No record shows 0 where the provider reported cached tokens. |
| INC-3 Switch-cost estimate uses stale or wrong prices | 0.35 | **1** | See below. |
| INC-4 Each process budgets alone against an account limit | 0.25 | **0** | NVIDIA returned 429s in several runs, A as well as Best. But the plugin's routing never raised the request rate: Best made no switches and used no LLM engine. By the committed criterion this is 0. The mechanism itself did occur, caused by the harness (see below). |

**Brier score** = mean of (p − outcome)²
= ((0.40−0)² + (0.10−0)² + (0.35−1)² + (0.25−0)²) / 4
= (0.16 + 0.01 + 0.4225 + 0.0625) / 4 = **0.164**.

Always predicting 0.5 would score 0.25; perfect foresight scores 0.

### INC-3 happened: the list price was stale, and the guard checked it against the same stale source

- **What.** Switch decisions are priced at list prices (POLICY.md), and Nemotron's list price
  came from Pi 1.8.0's model catalog (`prices/prices.json`, `list_prices`, checked 2026-12-11):
  $0.50 per million input, $2.15 output, $0.10 cached. On 2026-12-12 OpenRouter's public model list
  shows $0.30, $1.20 and $0.06. Every Best decision's estimate used the old price.
- **Why the guard missed it.** At the start of each run the plugin compares the price sheet with
  Pi's catalog and traces a `price_check`. Every check reported `"ok": true, "mismatches": []`,
  because the sheet had been copied from that catalog. The guard compared the price with its own
  source, which is the exact shape of interim incident INC-3.
- **Effect on decisions: none in direction.** At the true price a warm Nemotron token ($0.06/M) is
  even cheaper than a gpt-oss token ($0.20/M), so the step-downs the router refused would have
  been refused anyway.
- **Effect on reported cost: large.** Every list-price dollar figure for Nemotron is about 1.7×
  too high. RESULTS.md shows both the sheet price and the 2026-12-12 OpenRouter price.
- **Fix, not yet built.** The price check needs an independent source: the provider's own price
  endpoint, or a second catalog. A check against the sheet's own source proves nothing.

### INC-4's mechanism, caused by the harness, not the plugin

On 2026-12-12 between 08:47 and 09:56 UTC we ran two task sequences at once to save time. Both
called Nemotron on one NVIDIA account. NVIDIA returned 429 (Too Many Requests). Each Pi process
retried three times on its own, then the agent stopped. That is INC-4: per-process budgets against
a per-account limit. Five runs ended this way: A and Best on copier, A on fusesoc, A on
ytmusicapi, and a Best fusesoc run that had already fixed the task. Later, Best on ytmusicapi hit
429s while running alone: one process making fast calls is enough. We stopped running two jobs
at once, gave Pi more patient retries for every configuration, and redid those runs (RESULTS.md,
"Excluded runs").

## Other failures

### Caused by the plugin or its policy

1. **The cheap model abandoned a task while exploring** (tuning, `radiasoft__pykern-578`, policy
   2.0.0). The rules engine put the first calls on gpt-oss. After 9 calls gpt-oss asked the user
   where the column was defined and stopped. A headless run cannot answer. *Fix:* policy 2.1.0
   starts on the strong model and does not step down before the first edit. With 2.1.0 the same
   task passed.
2. **The cache model was wrong.** Policy 2.0.0 assumed NVIDIA has no prompt cache, because the
   short probes never showed a cached token. In real runs NVIDIA caches in whole 4,384-token
   blocks (found in tuning run `smoke-A-pykern`). With the wrong model, the estimate would have
   treated a warm Nemotron as cold and made step-downs look cheaper than they are. *Fix:* the cache
   is modelled in 2.1.0 (300 s, whole blocks), and a unit test pins it. The predictions note
   committed on 2026-12-11 repeats the old belief ("neither provider ... reported any cached
   token"). That sentence is wrong and is corrected here rather than by editing a committed file.
3. **The cost ceiling counted the money actually paid**, which is $0 on NVIDIA, so it could never
   trigger. Found while writing POLICY.md. *Fix:* it now counts spend at list prices (plugin
   1.1.0, before any held-out run).
4. **The receipt's "if pinned to Nemotron" estimate was below the actual Nemotron cost** (tuning:
   $0.046 estimated against $0.061 actual, for a run that was all Nemotron). The estimate treated
   the whole prefix as cached. *Fix:* calls that ran on the pinned model now count at their
   measured cost; only the other model's calls are estimated, in whole cache blocks.

### Caused by the models

5. **gpt-oss explains instead of editing.** B on pyinfra: after 17 calls gpt-oss wrote a correct
   diagnosis ("`open_channel` accepts a `timeout` argument, but the connector never passes one")
   and stopped without changing the code. B on copier and ytmusicapi stopped after 15–16 calls.
   This is the behaviour policy 2.1.0 routes around.
6. **gpt-oss ran a filesystem-wide search with a 2.8-hour timeout.** B on hermes-webui: its second
   tool call was `grep -R "onboarding" -n ..` from the filesystem root with `timeout: 10000`
   (seconds). Under emulation it never finished, and the agent hit Harbor's 50-minute limit after
   2 LLM calls.

### Caused by our infrastructure (none of these is a result; all were redone)

7. **The laptop slept and lost its network** (2026-12-11, about 21:49 UTC) in the middle of Best on
   hermes-webui: `getaddrinfo ENOTFOUND integrate.api.nvidia.com`. Every later job that night
   failed in seconds on DNS. We kept the machine awake for the rest of the runs.
8. **Installing Pi inside emulated containers hung or timed out.** A on pyinfra hung in setup for 4
   hours; B on fusesoc timed out after 24 minutes. The task image for fusesoc once failed to
   download `uv` from GitHub. *Fix:* a prebuilt Node 22 + Pi 1.8.0 bundle is uploaded instead
   (`scripts/build_bundle.sh`). Same versions; setup went from 3–30 minutes to seconds.
9. **Our first version of that bundle broke Harbor's run command** (Best on pyinfra, exit 127:
   `node: command not found`). Harbor filters Pi's output with `node -e` after sourcing
   `~/.nvm/nvm.sh`. *Fix:* the bundle install writes that file to put its Node on PATH, which is
   what nvm did.
