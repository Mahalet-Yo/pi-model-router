# Sources

Every behaviour of a provider, of Pi or of the routing plugin that the world or an incident
depends on is listed here by **alias**, with whether it is **documented** (a provider's or Pi's
own documentation) or **observed** (seen in this repository's code or in a run we made this
week). Full references are at the end. Quotes are verbatim; pages were opened on 10 December 2026.

## 1. Mechanisms by incident

### INC-1 · The Reviews Got Shallow Overnight (inside the plugin: policy)

| Claim in the incident | Basis | Alias |
|---|---|---|
| The plugin reads its thresholds and floors from named fields of a policy document, and re-reads it on every request | Observed: `loadPolicy()` is called inside `route` in `.pi/extensions/trp2-router.ts`; `decideRoute` reads `policy.step_up.signals.complexity_score_min`, `tool_calls_min`, `failed_attempts_min` | **Plugin code** |
| A renamed policy key is not an error: the comparison against `undefined` is `false`, the signal silently stops counting, and a hard task stays on the default model | Observed: `interim/observations/policy-field-rename.mjs` with the shipped engine. One key renamed: 2 signals instead of 3. Two keys renamed: `default_policy`, `gemini` | **Obs: policy rename** |
| A plugin can register a virtual model that routes each request to a physical model | Documented: "Register a selectable catalog entry that routes each request to a physical model." | **Pi extensions** |
| The session records which physical model actually answered, so a reviewer can see the downgrade after the fact | Documented: "The latest entry is the selected model, which may be a virtual model; assistant messages then name the physical model that answered." | **Pi session format** |
| In the world: protected paths have a floor tier read from one field, and a missing field means floor 0 | World component `software/model-router@1.0.0`, fault hook `policy_field_renamed` (failure mode `renamed-field-read-as-default`) | **Sim Hours model-router** |

### INC-2 · Gemini Spend Doubled Before Lunch (provider: usage reported differently)

| Claim in the incident | Basis | Alias |
|---|---|---|
| Google has renamed the cached-token usage field between API surfaces | Documented: "Read `interaction.usage.total_cached_tokens` instead of `response.usage_metadata.cached_content_token_count`." | **Gemini caching** |
| Cached input is billed at a fraction of the input price, so losing the cached count inflates metered cost | Documented: "Cached input tokens cost 95% less on Gemini 4 models and up to 90% less on Gemini 3 and 2.5 models." Gemini 3.5 Flash-Lite: input $0.30, output $2.50, context caching $0.03 per 1M tokens | **Gemini caching**, **Gemini pricing** |
| Implicit caching is on by default, which is why about 70% of Pi's input is cache hits on a normal day | Documented: "Implicit caching is enabled by default on all Gemini 2.5 and newer models." Pi resends the same long prefix every turn | **Gemini caching** |
| The same class of mismatch exists across providers: each names cached input differently | Documented: Anthropic `cache_read_input_tokens` ("Number of tokens retrieved from the cache for this request") with `input_tokens` excluding cached tokens; OpenAI `usage.input_tokens_details.cached_tokens` | **Prompt caching prices A**, **Prompt caching prices B** |
| Pi records cached reads and writes per message, so the meter has a ground truth to compare against | Documented: usage entry `{"input":0,"output":0,"cacheRead":50000,"cacheWrite":0,…,"cost":{…}}` | **Pi session format** |
| Reading cached tokens as 0 roughly doubles the per-request cost | Observed: `interim/observations/cached-tokens-read-as-zero.mjs` with the plugin's own `estimateModelCost`. $0.004664 billed against $0.009200 metered, 1.97x, for a 24k-token Pi request with 70% cache hits | **Obs: cached as zero** |
| In the world: the provider's account default moves to API v2 (`cache_read_tokens`), while the meter reads `cached_tokens` | World components `software/llm-provider@1.0.0` (fault hook `usage_fields_renamed`) and `software/usage-meter@1.0.0` (`cached_field`) | **Sim Hours llm-provider**, **Sim Hours usage-meter** |

### INC-3 · Routing Saved Money, Said the Dashboard (inside the plugin: cost guard and price sheet)

| Claim in the incident | Basis | Alias |
|---|---|---|
| The switch-cost estimate prices staying against switching from a per-model rate card (input, output, cache read, cache write) | Observed: `estimateSwitchCost(currentRates, targetRates, …)` in `engines/cost-estimator.ts` | **Plugin code** |
| Prices for the estimate come from the model registry, not from the provider's live price page | Observed: the extension reads `ctx.modelRegistry.find(...).cost` and appends it to `/tmp/trp2-pricing.log` on every request; Pi's model definitions carry `cost: { input, output, cacheRead, cacheWrite }` | **Plugin code**, **Pi extensions** |
| Moving the default from 3.1 to 3.5 Flash-Lite raises output price by two thirds, so a stale price sheet understates output-heavy work | Documented: 3.1 Flash-Lite input $0.25, output $1.50, caching $0.025; 3.5 Flash-Lite input $0.30, output $2.50, caching $0.03 | **Gemini pricing** |
| gpt-oss-20b is cheaper per output token than Flash-Lite, so the switch decision really depends on the prices used | Documented: "$0.20 per M input tokens, $0.30 per M output tokens" | **Workers AI gpt-oss-20b** |
| The policy file declares `cost_guard.require_verified_pricing: true`, but the rule engine does not read `cost_guard` today | Observed: `policy/default-policy.json` and `engines/rule-engine.ts` | **Plugin code** |
| In the world: a standing refresh job whose run "succeeds" but serves its cache; data freshness tells them apart | Sim Hours failure mode `stale-enrichment-cache` on a `worker` with a `refresh` job; check `data_fresh` | **Sim Hours catalogue** |

### INC-4 · The Release-Day Review Wall (Pi and provider: quota scope)

| Claim in the incident | Basis | Alias |
|---|---|---|
| Workers AI limits text generation per account, not per key | Documented: "300 requests per minute, unless the model requires the Workers Paid plan"; paid models are limited "per account, per model" | **Workers AI limits** |
| The same is true of Gemini, so the lesson carries over to the default provider | Documented: "Rate limits are applied per project, not per API key." | **Gemini rate limits** |
| Pi runs headless in CI as a long-lived process, one per runner | Documented: "RPC mode runs Pi as a long-lived subprocess controlled through JSON records on stdin and stdout." | **Pi RPC** |
| Each process enforcing its own limit multiplies the account's load by the process count | Sim Hours failure mode `rate-limit-per-process`, actions `worker.set_limiter {scope: shared}`, check `callers_within_rate_limit` | **Sim Hours catalogue** |
| Rotating a key does not reset an account limit, which is why the key rotation is unsafe | Follows from **Workers AI limits** (per account); a rotation with no grace period also breaks the running callers | **Workers AI limits** |

## 2. World facts by alias

| World fact | Basis | Alias |
|---|---|---|
| Pi auto-compaction starts when `contextTokens > contextWindow - reserveTokens`; defaults reserve 16384, keep 20000 | Documented | **Pi compaction** |
| "Summarization requests disable prompt-cache writes because these one-off prompts are unlikely to be reused." | Documented | **Pi compaction** |
| `model_select` fires on `/model`, `Ctrl+P` or `pi.setModel()`; restoring a session does not fire it | Documented | **Pi extensions** |
| `agent_before_settle` "is the final actionable boundary"; the plugin uses it to record the previous attempt's outcome | Documented, and observed in `.pi/extensions/trp2-router.ts` | **Pi extensions**, **Plugin code** |
| Anthropic's cache lives 5 minutes from the start of the request, writes cost 1.25x and reads 0.1x the input price | Documented: "By default, the cache has a 5-minute lifetime." "Cache write tokens with a 5-minute TTL are 1.25 times the base input tokens price." "Cache read tokens are 0.1 times the base input tokens price." | **Prompt caching prices A** |
| OpenAI caches prompts automatically, keeps entries about 5 to 10 minutes of inactivity in memory, and a different model may cache differently | Documented: "`in_memory`: Entries typically remain active for around 5 to 10 minutes of inactivity, up to one hour." "A different model can use different weights and caching behavior." | **Prompt caching prices B** |
| Workers AI is billed in Neurons at $0.011 per 1,000; limits reset daily at 00:00 UTC | Documented | **Workers AI pricing** |
| Gemini requests-per-day quotas reset at midnight Pacific | Documented: "Requests per day (RPD) quotas reset at midnight Pacific time." | **Gemini rate limits** |
| Step-down never fires today: `newIndependentTask` is hard-coded `false` | Observed in `.pi/extensions/trp2-router.ts` | **Plugin code** |
| The tests exercise `engines/rule-engine-test.js`, a JavaScript copy that has drifted from `engines/rule-engine.ts` (the copy ignores the policy's step-down flags) | Observed | **Plugin code** |

## 3. Where the world departs from the real systems

- **Model tiers.** The world routes laptop work across three Gemini tiers (Flash-Lite, Flash, Pro). Only Flash-Lite's price is quoted from **Gemini pricing**. The Flash and Pro prices in the world ($1.00 and $4.00 input per 1M) are assumptions, kept in proportion to Flash-Lite. The plugin in this repository routes between Flash-Lite and Workers AI gpt-oss-20b.
- **API versions.** The world's provider models the Gemini usage rename as an account-level "API v2" with a version pin. Google's documented change is a move between API surfaces (`generateContent` to Interactions), not a per-account switch. The mechanism is the same: a field the reader expects is no longer there.
- **Numbers.** Rates and prices in the simulation are integers (minor units, basis points), so spend figures are rounded.

## References

- **Pi extensions**: Pi coding agent, *Extensions*. https://raw.githubusercontent.com/earendil-works/pi/refs/heads/main/packages/coding-agent/docs/extensions.md (repository formerly `badlogic/pi-mono`).
- **Pi session format**: Pi coding agent, *Session File Format*. https://raw.githubusercontent.com/earendil-works/pi/refs/heads/main/packages/coding-agent/docs/session-format.md
- **Pi compaction**: Pi coding agent, *Compaction Reference*. https://raw.githubusercontent.com/earendil-works/pi/refs/heads/main/packages/coding-agent/docs/compaction.md
- **Pi RPC**: Pi coding agent, *RPC Mode*. https://raw.githubusercontent.com/earendil-works/pi/refs/heads/main/packages/coding-agent/docs/rpc.md
- **Prompt caching prices A**: Anthropic, *Prompt caching*, developer documentation. https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- **Prompt caching prices B**: OpenAI, *Prompt caching*, API documentation. https://developers.openai.com/api/docs/guides/prompt-caching
- **Gemini caching**: Google, *Context caching*, Gemini API documentation. https://aistudio.google.com/docs/caching (redirected from ai.google.dev/gemini-api/docs/caching)
- **Gemini rate limits**: Google, *Rate limits*, Gemini API documentation. https://aistudio.google.com/docs/rate-limits
- **Gemini pricing**: Google, *Gemini Developer API pricing*. https://aistudio.google.com/docs/pricing
- **Workers AI pricing**: Cloudflare, *Pricing*, Workers AI documentation. https://developers.cloudflare.com/workers-ai/platform/pricing/
- **Workers AI limits**: Cloudflare, *Limits*, Workers AI documentation. https://developers.cloudflare.com/workers-ai/platform/limits/
- **Workers AI gpt-oss-20b**: Cloudflare, *gpt-oss-20b* model page. https://developers.cloudflare.com/workers-ai/models/gpt-oss-20b/
- **Sim Hours model-router / llm-provider / usage-meter / task-runner**: published Sim Hours components `software/model-router@1.0.0`, `software/llm-provider@1.0.0`, `software/usage-meter@1.0.0`, `software/task-runner@1.0.0` (interfaces read with `component_get` on the authoring endpoint).
- **Sim Hours catalogue**: the engine's failure modes, generators, effects and checks (`interim/world` was compiled against it; `.pi/skills/simhours-scenario-author/reference/catalog.json`).
- **Plugin code**: this repository: `.pi/extensions/trp2-router.ts`, `engines/rule-engine.ts`, `engines/cost-estimator.ts`, `policy/default-policy.json`.
- **Obs: policy rename**: `interim/observations/policy-field-rename.mjs` and its output `policy-field-rename.out.txt` (run 10 December 2026, Node 18).
- **Obs: cached as zero**: `interim/observations/cached-tokens-read-as-zero.mjs` and its output `cached-tokens-read-as-zero.out.txt` (run 10 December 2026, Node 18).
