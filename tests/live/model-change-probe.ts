// Live probe for requirement 9: does a model change made during an agent run take effect at the
// next LLM call? Run by tests/live/run-model-change-probe.sh inside the pinned Pi container.
//
// PROBE_MODE=route    virtual model probe/switch: calls 1-2 go to gpt-oss-20b, calls 3+ to Gemini,
//                     with thinking medium on call 3 and high on calls 4+ (also checks whether an
//                     effort change keeps Gemini's cache).
// PROBE_MODE=setmodel physical model gpt-oss-20b; after the first tool result the probe calls
//                     pi.setModel(Gemini) while the agent run is still going.
// The probe logs what it asked for; the session file shows what actually answered each call.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";

const LOG = process.env.PROBE_LOG ?? "/out/probe.jsonl";
const log = (o: any) => appendFileSync(LOG, JSON.stringify({ ts: Date.now(), ...o }) + "\n");

export default function (pi: ExtensionAPI) {
  const mode = process.env.PROBE_MODE ?? "route";
  let n = 0;
  if (mode === "route") {
    pi.registerVirtualModel({
      provider: "probe",
      id: "switch",
      name: "probe switch",
      thinkingLevels: ["medium", "high"],
      route(request, ctx) {
        n++;
        const [sp, ...sid] = (process.env.PROBE_STRONG ?? "nvidia/nvidia/nemotron-3-ultra-550b-a55b").split("/");
        const gem = ctx.modelRegistry.find(sp, sid.join("/"))!;
        const oss = ctx.modelRegistry.find("cloudflare-workers-ai", "@cf/openai/gpt-oss-20b")!;
        // PROBE_PLAN, e.g. "oss,oss,gem,gem:high" ("gem" = the strong model PROBE_STRONG): one entry per call, the last one repeats.
        const plan = (process.env.PROBE_PLAN ?? "oss,oss,gem,gem:high").split(",");
        const [which, lvl] = plan[Math.min(n, plan.length) - 1].split(":");
        const model = which === "gem" ? gem : oss;
        const thinkingLevel = (lvl ?? "medium") as any;
        log({ mode, call: n, reason: request.reason, asked: `${model.provider}/${model.id}`, thinkingLevel });
        return { model, thinkingLevel };
      },
    });
  } else {
    let switched = false;
    pi.on("tool_result", async (_e, ctx) => {
      if (switched) return;
      switched = true;
      const gem = ctx.modelRegistry.find("google", "gemini-3.8-flash")!;
      const ok = await pi.setModel(gem);
      log({ mode, event: "setModel during run", to: "google/gemini-3.8-flash", ok, idle: ctx.isIdle() });
    });
  }
  pi.on("message_end", async (e: any) => {
    const m = e.message;
    if (m?.role !== "assistant") return;
    log({ mode, event: "answered", model: `${m.provider}/${m.model}`, thinkingLevel: m.thinkingLevel ?? null, usage: { input: m.usage?.input, cacheRead: m.usage?.cacheRead, cacheWrite: m.usage?.cacheWrite, output: m.usage?.output } });
  });
}
