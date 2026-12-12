"""Copy one Harbor job into runs/<config>/<task>/ and, for Best, write traces/<task>.jsonl.

Usage (from the repository root):
    python scripts/collect.py --config A    --job ../trp2-jobs/heldout/A-<task>
    python scripts/collect.py --config Best --job ../trp2-jobs/heldout/Best-<task>

Everything in runs/<config>/<task>/summary.json is computed here from files that are copied next
to it: Harbor's result.json (test outcome, timings), Pi's session file (one assistant message per
LLM call, with the usage the provider reported) and, for Best, the plugin's trace.

Definitions (also in RESULTS.md):
  passed           Harbor verifier reward == 1
  calls            assistant messages in the Pi session (one per LLM call)
  uncached input   usage.input + usage.cacheWrite
  cached input     usage.cacheRead
  cache hit rate   cacheRead / (input + cacheRead + cacheWrite)
  latency per call session entry time (response finished) minus message.timestamp (request start)
  wall clock       Harbor agent_execution finished_at - started_at
  switches         consecutive LLM calls answered by different models
  cost paid        sum of usage.cost.total (Pi prices each call with its catalog = what was paid)
  cost at list     the same tokens at prices/prices.json list_prices where present, else paid prices
"""

from __future__ import annotations

import argparse
import os
import stat
import json
import shutil
import statistics
from datetime import datetime
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PRICES = json.loads((REPO / "prices/prices.json").read_text(encoding="utf-8"))


def ts(s: str | None) -> float | None:
    if not s:
        return None
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def rates(model: str, basis: str) -> dict:
    if basis == "list" and model in PRICES.get("list_prices", {}):
        return PRICES["list_prices"][model]
    return PRICES["models"].get(model, {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0})


def cost(model: str, u: dict, basis: str) -> float:
    r = rates(model, basis)
    return (u["input"] * r["input"] + u["cacheRead"] * r["cacheRead"] + u["cacheWrite"] * r["cacheWrite"] + u["output"] * r["output"]) / 1e6


def session_calls(session_files: list[Path]) -> list[dict]:
    calls = []
    for f in session_files:
        for line in f.read_text(encoding="utf-8").splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            m = e.get("message") if e.get("type") == "message" else None
            if not m or m.get("role") != "assistant" or not m.get("usage"):
                continue
            u = {k: int(m["usage"].get(k) or 0) for k in ("input", "output", "cacheRead", "cacheWrite")}
            end = ts(e.get("timestamp"))
            start = m.get("timestamp") / 1000 if isinstance(m.get("timestamp"), (int, float)) else None
            calls.append(
                {
                    "model": f"{m.get('provider')}/{m.get('model')}",
                    "usage": u,
                    "cost_reported": float((m["usage"].get("cost") or {}).get("total") or 0),
                    "stop_reason": m.get("stopReason"),
                    "error": (m.get("errorMessage") or "")[:300] or None,
                    "latency_s": (end - start) if (end and start) else None,
                    "started": start,
                }
            )
    calls.sort(key=lambda c: c["started"] or 0)
    return calls


def summarise(calls: list[dict], result: dict) -> dict:
    tot = {k: sum(c["usage"][k] for c in calls) for k in ("input", "output", "cacheRead", "cacheWrite")}
    prompt = tot["input"] + tot["cacheRead"] + tot["cacheWrite"]
    split = {"cached_input": 0.0, "uncached_input": 0.0, "output": 0.0}
    split_paid = {"cached_input": 0.0, "uncached_input": 0.0, "output": 0.0}
    for c in calls:
        for basis, sp in (("list", split), ("paid", split_paid)):
            r = rates(c["model"], basis)
            u = c["usage"]
            sp["cached_input"] += u["cacheRead"] * r["cacheRead"] / 1e6
            sp["uncached_input"] += (u["input"] * r["input"] + u["cacheWrite"] * r["cacheWrite"]) / 1e6
            sp["output"] += u["output"] * r["output"] / 1e6
    lats = [c["latency_s"] for c in calls if c["latency_s"] is not None]
    switches = sum(1 for a, b in zip(calls, calls[1:]) if a["model"] != b["model"])
    mix: dict = {}
    for c in calls:
        mix[c["model"]] = mix.get(c["model"], 0) + 1
    vr = result.get("verifier_result") or {}
    reward = (vr.get("rewards") or {}).get("reward") if isinstance(vr.get("rewards"), dict) else vr.get("reward")
    ae = result.get("agent_execution") or {}
    wall = (ts(ae.get("finished_at")) or 0) - (ts(ae.get("started_at")) or 0) if ae.get("started_at") else None
    exc = result.get("exception_info") or {}
    return {
        "task": result.get("task_name"),
        "trial": result.get("trial_name"),
        "reward": reward,
        "passed": reward == 1 or reward == 1.0,
        "exception": exc.get("exception_type"),
        "calls": len(calls),
        "errored_calls": sum(1 for c in calls if c["stop_reason"] == "error"),
        "rate_limited_calls": sum(1 for c in calls if c["stop_reason"] == "error" and (c["error"] or "").startswith("429")),
        # How the agent's last LLM call ended. A run whose last call is a provider or network
        # error was stopped by the infrastructure, not by the agent, and is redone (RESULTS.md).
        "last_call_stop_reason": calls[-1]["stop_reason"] if calls else None,
        "last_call_error": calls[-1]["error"] if calls and calls[-1]["stop_reason"] == "error" else None,
        "model_mix": mix,
        "switches": switches,
        "tokens": tot,
        "cache_hit_rate": (tot["cacheRead"] / prompt) if prompt else 0.0,
        "cost_paid_usd": sum(c["cost_reported"] for c in calls),
        "cost_paid_split_usd": split_paid,
        "cost_list_usd": sum(split.values()),
        "cost_list_split_usd": split,
        "median_latency_s": statistics.median(lats) if lats else None,
        "wall_clock_s": wall,
    }


def merge_trace(trace_files: list[Path], outcome: dict) -> list[dict]:
    decisions, usage, other = {}, {}, []
    for f in sorted(trace_files):
        for line in f.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            key = (r.get("session"), r.get("seq"))
            if r["type"] == "decision":
                decisions[key] = r
            elif r["type"] == "usage" and r.get("seq") is not None:
                usage[key] = r
            elif r["type"] == "subtask":
                decisions.setdefault(key, {}).update({"subtask_result": r})
            else:
                other.append(r)
    out = []
    for key, d in sorted(decisions.items(), key=lambda kv: (kv[0][0] or "", kv[0][1] or 0)):
        u = usage.get(key)
        out.append(
            {
                **d,
                "actual_usage": u and u["usage"],
                "actual_cost_paid_usd": u and u["cost_reported_usd"],
                "actual_cost_at_basis_usd": u and u.get("cost_at_basis_usd"),
                "estimate_error_usd": u and u.get("estimate_error_usd"),
                "actual_latency_ms": u and u.get("latency_ms"),
                "task_outcome": outcome,
            }
        )
    for r in other:
        out.append({**r, "task_outcome": outcome})
    return out


def _force_remove(func, path, _exc) -> None:
    """Files copied out of the container can be read-only on Windows: clear the flag and retry."""
    os.chmod(path, stat.S_IWRITE)
    for p in Path(path).rglob("*") if Path(path).is_dir() else []:
        os.chmod(p, stat.S_IWRITE)
    func(path)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True, choices=["A", "B", "Best"])
    ap.add_argument("--job", required=True, type=Path)
    ap.add_argument("--out", type=Path, default=REPO, help="where runs/ and traces/ go (default: the repo)")
    a = ap.parse_args()
    for trial in sorted(p for p in a.job.iterdir() if p.is_dir() and (p / "result.json").exists()):
        result = json.loads((trial / "result.json").read_text(encoding="utf-8"))
        task = (result.get("task_name") or trial.name).split("/")[-1]
        dest = a.out / "runs" / a.config / task
        if dest.exists():
            shutil.rmtree(dest, onexc=_force_remove)
        dest.mkdir(parents=True)
        for name in ("result.json", "config.json", "exception.txt", "trial.log"):
            if (trial / name).exists():
                shutil.copy2(trial / name, dest / name)
        for sub in ("agent", "verifier"):
            if (trial / sub).exists():
                shutil.copytree(trial / sub, dest / sub, ignore=shutil.ignore_patterns("setup"))
        sessions = sorted((dest / "agent/pi/sessions").glob("*.jsonl"))
        summary = summarise(session_calls(sessions), result)
        summary["config"] = a.config
        summary["job"] = a.job.name
        (dest / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
        if a.config == "Best":
            traces = sorted((dest / "agent/trp2").glob("trace-*.jsonl"))
            outcome = {"passed": summary["passed"], "reward": summary["reward"], "exception": summary["exception"]}
            merged = merge_trace(traces, outcome)
            (a.out / "traces").mkdir(exist_ok=True)
            (a.out / "traces" / f"{task}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in merged), encoding="utf-8")
        print(json.dumps({k: summary[k] for k in ("config", "task", "passed", "calls", "switches", "cost_paid_usd", "cost_list_usd", "median_latency_s", "wall_clock_s", "exception")}))


if __name__ == "__main__":
    main()
