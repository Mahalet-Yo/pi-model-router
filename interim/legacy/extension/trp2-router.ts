import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync, appendFileSync } from "node:fs";
import { decideRoute, type RoutingPolicy } from "../../engines/rule-engine.ts";

const ROUTER_PROVIDER = "trp2";
const ROUTER_MODEL = "adaptive";

const CHEAP_MODEL = {
  provider: "google",
  id: "gemini-3.5-flash-lite",
};

const ALTERNATIVE_MODEL = {
  provider: "cloudflare-workers-ai",
  id: "@cf/openai/gpt-oss-20b",
};

function loadPolicy(): RoutingPolicy {
  return JSON.parse(
    readFileSync("policy/default-policy.json", "utf8"),
  ) as RoutingPolicy;
}

export default function (pi: ExtensionAPI) {
  let previousAttemptSucceeded = false;

  pi.on("agent_before_settle", (event) => {
    previousAttemptSucceeded = event.outcome === "completed";
  });
  
  pi.registerVirtualModel({
    provider: ROUTER_PROVIDER,
    id: ROUTER_MODEL,
    name: "TRP2 Adaptive Router",
    thinkingLevels: ["off", "minimal", "low", "medium", "high", "xhigh"],

    route: async (request, ctx) => {
      const cheap = ctx.modelRegistry.find(
        CHEAP_MODEL.provider,
        CHEAP_MODEL.id,
      );

      const alternative = ctx.modelRegistry.find(
        ALTERNATIVE_MODEL.provider,
        ALTERNATIVE_MODEL.id,
      );

      if (!cheap || !alternative) {
        throw new Error(
          "TRP2 Router: one or more physical models are unavailable.",
        );
      }

      appendFileSync(
        "/tmp/trp2-pricing.log",
        JSON.stringify({
          gemini: cheap.cost,
          cloudflare: alternative.cost,
        }) + "\\n",
      );

      const messages = request.messages as any[];
      const lastUserIndex = messages.findLastIndex(
        (message) => message.role === "user",
      );
      const currentMessages = messages.slice(lastUserIndex);

      const lastUserMessage = messages[lastUserIndex];
      const userText = Array.isArray(lastUserMessage?.content)
        ? lastUserMessage.content
            .filter((part: any) => part.type === "text")
            .map((part: any) => part.text)
            .join(" ")
        : String(lastUserMessage?.content ?? "");

      const toolCalls = currentMessages.reduce(
        (total, message) =>
          total +
          (Array.isArray(message.content)
            ? message.content.filter(
                (part: any) => part.type === "toolCall",
              ).length
            : 0),
        0,
      );

      const failedAttempts = currentMessages.filter(
        (message) => message.role === "toolResult" && message.isError,
      ).length;

      const complexKeywords =
        /\b(debug|implement|refactor|architecture|algorithm|integrate|complex|error|bug|test)\b/i;

      const complexityScore =
        userText.length > 800 || complexKeywords.test(userText) ? 0.8 : 0.2;

      const signals = {
        complexityScore,
        toolCalls,
        failedAttempts,
        previousAttemptSucceeded,
        newIndependentTask: false,
      };

      const policy = loadPolicy();
      const decision = decideRoute(signals, policy);

      const selectedModel =
        decision.selectedModel === "cloudflare" ? alternative : cheap;

      console.log("[TRP2 Router]", {
        selectedModel: decision.selectedModel,
        reason: decision.reason,
        signals,
        signalsMatched: decision.signalsMatched,
      });

      return {
        model: selectedModel,
        thinkingLevel: request.thinkingLevel,
      };
    },
  });
}
