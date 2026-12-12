# pi-model-router

A model-routing plugin for the [Pi coding agent](https://github.com/earendil-works/pi). It
registers the virtual model **`trp2/adaptive`**. Before every LLM call Pi asks the plugin which
real model to use. The plugin reads the conversation, applies a written policy
(`policy/policy.json`) and answers with a model and an effort level. Every decision is written
to a trace, and every run ends with a cost receipt.

The pool:

| Role | Model | Provider |
|---|---|---|
| A, `strong` | Nemotron 3 Ultra 550B A55B (`nvidia/nemotron-3-ultra-550b-a55b`) | NVIDIA build, free tier |
| B, `cheap` | gpt-oss-20b (`@cf/openai/gpt-oss-20b`) | Cloudflare Workers AI |
| optional engine | Jev (`typesafe/jev`) | Cloudflare Workers AI |

## Install and run

**One command to install the plugin into the pinned Pi (1.8.0):**

```bash
scripts/install.sh      # npm i -g @earendil-works/pi-coding-agent@1.8.0, then copies the plugin
                        # to ~/.pi/agent/extensions/trp2-router/ (auto-discovered by Pi)
pi --model trp2/adaptive
```

**One command to run a configuration on a list of task ids** (Harbor, one task at a time, each
job collected into `runs/<config>/<task>/` and, for Best, `traces/<task>.jsonl`):

```bash
scripts/run_config.sh Best jobs copier-org__copier-2646 olofk__fusesoc-776_interface   # A, B or Best
```

Inside Pi, `/route` explains recent decisions, `/route receipt` prints the receipt and
`/route off` pins the strong model; `TRP2_ROUTING=off` starts with routing off.

Development setup (Node 23.6 or newer for the tests; Python 3.12+ and Docker for Harbor):

```bash
pip install harbor==0.28.0 && npm test
```

Put `NVIDIA_API_KEY`, `CLOUDFLARE_API_KEY` and `CLOUDFLARE_ACCOUNT_ID` in `.env` (ignored by
git). Then run one configuration on one task:

```bash
scripts/run.sh Best copier-org__copier-2646 jobs        # A, B or Best
python scripts/collect.py --config Best --job jobs/Best-copier-org__copier-2646
```

`run.sh` runs Harbor with the adapter `harbor_adapter/routed_pi.py`. The adapter installs Pi
1.8.0 inside the task container and, for Best, uploads the plugin and passes
`--extension /tmp/trp2/.pi/extensions/trp2-router.ts --model trp2/adaptive`. A and B are the
same adapter with routing off, pinned to one model. Pi only ever runs inside the container. The
keys go into the container from the host environment and never appear on a command line.
`collect.py` copies the job into `runs/<config>/<task>/`, computes `summary.json` and, for Best,
writes `traces/<task>.jsonl`. `python scripts/results.py` builds the table in `RESULTS.md`.
`scripts/run_heldout.sh <jobs-dir>` runs and collects all fifteen held-out jobs, one at a time.

Optional, and recommended on a machine that emulates x86: run `scripts/build_bundle.sh` once. It
packs Node 22 and Pi 1.8.0 into `.bundle/` (ignored by git), and the adapter then uploads and
unpacks that file instead of downloading nvm, Node and Pi inside every task container. That took
3 to 30 minutes per container under emulation, and sometimes hung.

To use the plugin in your own Pi session, outside Harbor:
`pi -e ./.pi/extensions/trp2-router.ts --model trp2/adaptive`. Inside the session, `/route`
explains the latest decision in plain words, `/route receipt` prints the receipt, and
`/route off` pins the session to the strong model.

Versions: Pi `@earendil-works/pi-coding-agent` 1.8.0, Harbor 0.28.0, dataset
`swe-rebench/swe-rebench-leaderboard`, Node 22 in the containers.

## Repository layout

```
.pi/extensions/trp2-router.ts  the plugin: virtual model, route(), trace, receipt, /route, delegate tool
src/                           policy loading and validation, signals, economics, decide(), engines,
                               trace, receipt, sub-task spawning, plain-words explanations
policy/policy.json             the routing policy (version 2.1.0), explained in POLICY.md
prices/prices.json             the price sheet (paid prices and list prices, with a checked date)
harbor_adapter/routed_pi.py    the Harbor agent: Pi plus this plugin
scripts/                       install.sh, run_config.sh, run.sh, collect.py, results.py,
                               reconstruct_receipt.ts, explain_trace.py (one decision in words)
tests/                         unit tests (npm test); tests/live/ holds the model-change probes and their output
runs/, traces/                 Harbor output for A, B and Best on the held-out tasks; Best's decision traces
HELDOUT.md                     the shared held-out list, unchanged
interim/                       the Week 1 interim (Sim Hours world and incidents); interim/legacy/ is the interim plugin
```

Read POLICY.md, DESIGN.md, RESULTS.md, FAILURES.md, CLAIMS.md, KNOWN_GAPS.md and MEMO.md for the
write-up.

## Credits

- **Pi** (MIT, Earendil Works) is not copied into this repository. The adapter installs it from
  npm. The plugin uses only Pi's documented extension API (`registerVirtualModel`, events,
  `registerTool`, `registerCommand`).
- `src/subtask.ts`: the way the child `pi` process is found and spawned (`piInvocation`, the
  `--mode json -p --no-session` flags, and reading `message_end` events for usage) is adapted
  from the sub-agent example in Pi's documentation (MIT). The spec format, the model choice and
  the cost accounting are my own.
- `harbor_adapter/routed_pi.py` subclasses Harbor's own Pi adapter
  (`harbor.agents.installed.pi.Pi`). It overrides only the install step (nvm from the release
  script instead of a git clone, which failed under emulation), the file upload and the flags.
- Everything else (policy, signals, economics, decision rules, trace, receipt, tests, probes,
  scripts and documents) is my own work, rebuilt from the interim plugin (`interim/legacy/`).
- AI assistance: I wrote this project with an AI coding assistant (Claude Code), and I reviewed
  and ran everything it produced.

## Author

Mahlet (GitHub [@Mahalet-Yo](https://github.com/Mahalet-Yo)), 10 Academy TRP2.
