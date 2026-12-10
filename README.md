# pi-model-router

A model-routing plugin for the [Pi coding agent](https://github.com/earendil-works/pi). It
registers the virtual model `trp2/adaptive`. For every request it scores the task, applies a
routing policy and sends the request to a physical model: a cheap default, or a step-up model
when the task looks hard or is failing.

This repository is the TRP2 Week 1 project. It holds the plugin and, under `interim/`, the
**Week 1 Interim: A World Where Routing Fails**: a Sim Hours world of the plugin's target
platform and four admitted incidents in which model routing goes wrong.

## Repository layout

```
.pi/extensions/trp2-router.ts   the Pi extension (virtual model trp2/adaptive, /route decisions)
engines/rule-engine.ts          step-up / step-down rules over the extracted signals
engines/cost-estimator.ts       per-request cost and the switch-cost estimate (stay vs switch)
policy/default-policy.json      the routing policy the extension re-reads on every request
tests/                          node:test suites for both engines (npm test)
PREDICTIONS.md                  interim: probability that this plugin causes each incident
interim/
  world/world.yaml              the Sim Hours world (v2) loaded into the project
  world/scenarios/<id>/         each incident: scenario.yaml (public), sealed.yaml, rubric.yaml
  ADMISSION.md                  each incident's admission result and date
  PLAYS.md                      baseline plays from admission; why author play was not possible
  SOURCES.md                    every mechanism by alias: documented or observed, with references
  observations/                 small scripts run against this plugin's code, with their output
.pi/skills/                     the Sim Hours authoring skills (world and scenario author)
```

## The plugin

| Piece | What it does |
|---|---|
| Signals | Complexity (prompt length and keywords), tool calls and failed tool results in the current turn, and whether the previous attempt succeeded (`agent_before_settle`) |
| Policy | Default model; step up when `minimum_signals` of three thresholds match; step down on a new, simple, independent task after a success |
| Models | Default `google/gemini-3.5-flash-lite`; step-up `cloudflare-workers-ai/@cf/openai/gpt-oss-20b` |
| Cost | `estimateModelCost` prices uncached input, cached input, cache writes and output; `estimateSwitchCost` compares staying against switching |

Run the tests (Node 18 or newer):

```bash
npm test
```

Load the plugin in Pi by placing this repository's `.pi/` next to your project, then select
the model `trp2/adaptive`.

## The interim: a world where routing fails

**The world.** Copperline is a fictional payments company whose forty engineers use Pi through
this plugin. The world is built on the Sim Hours software domain's published components:
`task-runner` (Pi sessions), `model-router` (this plugin), `llm-provider` (Gemini) and
`usage-meter` (FinOps metering). Units model CI's review runner on Workers AI, the price sync,
decision-record telemetry and the runbooks. Every component card names its owner and who is
paged. See `interim/world/world.yaml`.

**The incidents.** All four are admitted on Sim Hours (`interim/ADMISSION.md`):

| # | Title | Caused by | Mechanism | Decoy |
|---|---|---|---|---|
| INC-1 | The Reviews Got Shallow Overnight | the plugin's policy | a renamed policy field is read as missing, so the review floor drops to 0 | a Gemini Pro snapshot change that morning |
| INC-2 | Gemini Spend Doubled Before Lunch | the provider | usage reports cached tokens under a new field; the meter reads 0 cached | a Gemini latency incident earlier that morning |
| INC-3 | Routing Saved Money, Said the Dashboard | the plugin's cost guard | the price sync serves a stale cached price sheet, so the switch-cost estimate is wrong | a dashboard tile republished 30 minutes before the page |
| INC-4 | The Release-Day Review Wall | Pi in CI and the provider's quota | each Pi process limits itself alone against a per-account limit | a dashboard change at 14:05 (the latest change) |

Each mechanism is cited in `interim/SOURCES.md`. Two of them are reproduced against this
plugin's own code in `interim/observations/`.

## Status and known gaps (honest list)

- Step-down never fires: `newIndependentTask` is hard-coded `false` in the extension.
- `cost_guard` in the policy is not read by the rule engine yet.
- The tests run `engines/rule-engine-test.js`, a JavaScript copy that has drifted from the
  TypeScript engine.
- Nothing validates the policy file. A renamed key silently disables a signal (see INC-1 and
  `interim/observations/policy-field-rename.out.txt`).

These gaps are the reasons behind the probabilities in `PREDICTIONS.md`.

## Author

Mahlet (GitHub [@Mahalet-Yo](https://github.com/Mahalet-Yo)), 10 Academy TRP2.
