// Signals read from the session itself (requirement 6). Pure functions over Pi's message list,
// so they can be tested without Pi and replayed from a trace.
import type { Policy } from "./policy.ts";

export interface Signals {
  failed_command: boolean;
  failing_tests: boolean;
  repeated_edit: boolean;
  no_progress: boolean;
  has_edited: boolean;
  calls: number;
  calls_since_edit: number;
  tool_results: number;
  errors_in_recent: number;
  most_edited: { path: string; count: number } | null;
  touched_paths: string[];
  prompt_tokens_est: number;
  avg_output_tokens: number;
  avg_growth_tokens: number;
  thinking_blocks: Record<string, number>;
  tool_calls_by_model: Record<string, number>;
  task_chars: number;
}

const EDIT_TOOLS = new Set(["edit", "write"]);
const PATH_TOOLS = new Set(["read", "edit", "write", "ls", "grep", "find"]);
const TEST_COMMAND = /\b(pytest|py\.test|tox|nox|unittest|nosetests|make\s+test|npm\s+(run\s+)?test|go\s+test|cargo\s+test)\b/;
export const FAILING_TEST_OUTPUT = /(\b\d+\s+failed\b|\bFAILED\b|\bAssertionError\b|\bERROR(S)?\b:|Traceback \(most recent call last\)|\bE\s{3})/;

function textOf(content: any): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b: any) => (b?.type === "text" ? b.text : "")).join("\n");
}

function promptOf(u: any): number {
  return (u?.input ?? 0) + (u?.cacheRead ?? 0) + (u?.cacheWrite ?? 0);
}

export function taskText(messages: readonly any[]): string {
  const first = messages.find((m) => m.role === "user");
  return first ? textOf(first.content) : "";
}

export function extractSignals(messages: readonly any[], policy: Policy): Signals {
  const su = policy.step_up;
  const assistants = messages.filter((m) => m.role === "assistant");
  const calls: Map<string, { name: string; args: any }> = new Map();
  const editCounts: Map<string, number> = new Map();
  const editOrder: string[] = [];
  const touched = new Set<string>();
  const thinking: Record<string, number> = {};
  const toolCallsBy: Record<string, number> = {};
  const bashResults: { command: string; isError: boolean; text: string }[] = [];
  let lastEditIdx = -1;
  let assistantIdx = 0;
  let toolResults = 0;
  const recentErrors: boolean[] = [];

  for (const m of messages) {
    if (m.role === "assistant") {
      assistantIdx++;
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b?.type === "toolCall") {
          const mk = `${m.provider}/${m.model}`;
          toolCallsBy[mk] = (toolCallsBy[mk] ?? 0) + 1;
          calls.set(b.id, { name: b.name, args: b.arguments ?? {} });
          const p = b.arguments?.path ?? b.arguments?.file_path;
          if (typeof p === "string" && PATH_TOOLS.has(b.name)) touched.add(p);
          if (b.name === "bash" && typeof b.arguments?.command === "string") {
            for (const t of b.arguments.command.match(/[\w./-]+\/[\w./-]+/g) ?? []) touched.add(t);
          }
        }
        if (b?.type === "thinking") {
          const k = `${m.provider}/${m.model}`;
          thinking[k] = (thinking[k] ?? 0) + 1;
        }
      }
    } else if (m.role === "toolResult") {
      toolResults++;
      recentErrors.push(!!m.isError);
      const call = calls.get(m.toolCallId);
      const name = m.toolName ?? call?.name;
      if (name === "bash") {
        bashResults.push({ command: String(call?.args?.command ?? ""), isError: !!m.isError, text: textOf(m.content) });
      }
      if (EDIT_TOOLS.has(name) && !m.isError) {
        const p = call?.args?.path ?? call?.args?.file_path ?? "?";
        editCounts.set(p, (editCounts.get(p) ?? 0) + 1);
        editOrder.push(p);
        lastEditIdx = assistantIdx;
      }
    }
  }

  const k = su.recent_tool_results;
  const recentBash = bashResults.slice(-k);
  const lastBash = bashResults.at(-1);
  const failedCommand = !!lastBash?.isError;
  const failingTests = recentBash.some((r) => TEST_COMMAND.test(r.command) && (r.isError || FAILING_TEST_OUTPUT.test(r.text)));

  // Repeated edits: the same file among the most recent edits, at least repeated_edit_count times.
  const window = editOrder.slice(-4 * su.repeated_edit_count);
  const winCounts = new Map<string, number>();
  for (const p of window) winCounts.set(p, (winCounts.get(p) ?? 0) + 1);
  let most: { path: string; count: number } | null = null;
  for (const [path, count] of winCounts) if (!most || count > most.count) most = { path, count };
  const repeatedEdit = !!most && most.count >= su.repeated_edit_count;

  const callsSinceEdit = lastEditIdx < 0 ? assistants.length : assistants.length - lastEditIdx;
  const noProgress = callsSinceEdit >= su.no_progress_calls;

  // Prompt size of the next request: the last reported prompt + its output + what was added since.
  let promptEst = 0;
  const lastAssistantPos = messages.map((m) => m.role).lastIndexOf("assistant");
  const lastA = lastAssistantPos >= 0 ? messages[lastAssistantPos] : null;
  if (lastA?.usage && promptOf(lastA.usage) > 0) {
    const after = messages.slice(lastAssistantPos + 1);
    const addedChars = after.reduce((n: number, m: any) => n + textOf(m.content).length, 0);
    promptEst = promptOf(lastA.usage) + (lastA.usage.output ?? 0) + Math.ceil(addedChars / 4);
  } else {
    const chars = messages.reduce((n: number, m: any) => n + textOf(m.content).length, 0);
    promptEst = Math.ceil(chars / 4) + 3000; // + system prompt and tool definitions
  }

  const recent = assistants.filter((a) => a.usage).slice(-5);
  const avgOut = recent.length ? Math.round(recent.reduce((n, a) => n + (a.usage.output ?? 0), 0) / recent.length) : 800;
  let growth = 1500;
  if (recent.length >= 2) {
    const ps = recent.map((a) => promptOf(a.usage));
    growth = Math.max(0, Math.round((ps.at(-1)! - ps[0]) / (ps.length - 1)));
  }

  return {
    failed_command: failedCommand,
    failing_tests: failingTests,
    repeated_edit: repeatedEdit,
    no_progress: noProgress,
    has_edited: editOrder.length > 0,
    calls: assistants.length,
    calls_since_edit: callsSinceEdit,
    tool_results: toolResults,
    errors_in_recent: recentErrors.slice(-k).filter(Boolean).length,
    most_edited: most,
    touched_paths: [...touched].slice(-50),
    prompt_tokens_est: promptEst,
    avg_output_tokens: avgOut,
    avg_growth_tokens: growth,
    thinking_blocks: thinking,
    tool_calls_by_model: toolCallsBy,
    task_chars: taskText(messages).length,
  };
}

/** Signals named in the policy that are currently on. */
export function activeSignals(s: Signals, policy: Policy): string[] {
  return policy.step_up.signals.filter((name) => (s as any)[name] === true);
}

/** Floors whose paths appear in the task text or in a path the session touched. */
export function matchedFloors(policy: Policy, task: string, touched: string[]): { name: string; min_tier: number; matched: string }[] {
  const out: { name: string; min_tier: number; matched: string }[] = [];
  const hay = [task, ...touched];
  for (const f of policy.floors) {
    for (const p of f.paths) {
      const hit = hay.find((h) => h.includes(p));
      if (hit !== undefined) {
        out.push({ name: f.name, min_tier: f.min_tier, matched: p });
        break;
      }
    }
  }
  return out;
}
