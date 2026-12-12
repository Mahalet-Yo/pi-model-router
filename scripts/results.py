"""Build the results table from runs/<config>/<task>/summary.json (written by collect.py).

Prints a Markdown table: one row per configuration, totals over the held-out tasks.
Cost per passed task = total cost / tasks passed (all spend counts, including failed tasks).
"""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
HELDOUT = [
    "nesquena__hermes-webui-330_interface",
    "pyinfra-dev__pyinfra-1679_interface",
    "copier-org__copier-2646",
    "olofk__fusesoc-776_interface",
    "sigma67__ytmusicapi-909_interface",
]


# Nemotron's list price as OpenRouter published it on 2026-12-12 (the price sheet used Pi's catalog
# entry, $0.50/$2.15/$0.10, which was stale: see FAILURES.md, INC-3). gpt-oss at Workers AI's price.
LIVE = {
    "nvidia/nvidia/nemotron-3-ultra-550b-a55b": {"input": 0.30, "output": 1.20, "cacheRead": 0.06},
    "cloudflare-workers-ai/@cf/openai/gpt-oss-20b": {"input": 0.20, "output": 0.30, "cacheRead": 0.20},
}


def live_cost(config: str, task: str) -> float:
    total = 0.0
    for f in (REPO / "runs" / config / task / "agent/pi/sessions").glob("*.jsonl"):
        for line in f.read_text(encoding="utf-8").splitlines():
            m = (json.loads(line).get("message") or {})
            if m.get("role") != "assistant" or not m.get("usage"):
                continue
            r = LIVE.get(f"{m.get('provider')}/{m.get('model')}")
            if not r:
                continue
            u = m["usage"]
            total += ((u.get("input", 0) + u.get("cacheWrite", 0)) * r["input"] + u.get("cacheRead", 0) * r["cacheRead"] + u.get("output", 0) * r["output"]) / 1e6
    return total


def load(config: str) -> list[dict]:
    out = []
    for t in HELDOUT:
        p = REPO / "runs" / config / t / "summary.json"
        if p.exists():
            x = json.loads(p.read_text(encoding="utf-8"))
            x["cost_live_usd"] = live_cost(config, t)
            out.append(x)
    return out


def money(x: float | None) -> str:
    return "n/a" if x is None else f"${x:.4f}"


def row(config: str, basis: str) -> list[str] | None:
    s = load(config)
    if not s:
        return None
    passed = sum(1 for x in s if x["passed"])
    key = "cost_list_usd" if basis == "list" else "cost_paid_usd"
    split = {k: sum(x[key.replace("_usd", "_split_usd")][k] for x in s) for k in ("cached_input", "uncached_input", "output")}
    total = sum(x[key] for x in s)
    per = (lambda v: v / passed) if passed else (lambda v: None)
    live = sum(x["cost_live_usd"] for x in s)
    tokens_in = sum(x["tokens"]["input"] + x["tokens"]["cacheRead"] for x in s)
    cached = sum(x["tokens"]["cacheRead"] for x in s)
    lat = [x["median_latency_s"] for x in s if x.get("median_latency_s") is not None]
    wall = [x["wall_clock_s"] for x in s if x.get("wall_clock_s") is not None]
    return [
        config,
        f"{passed}/{len(s)}",
        money(total),
        money(per(total)),
        f"{money(per(split['cached_input']))} / {money(per(split['uncached_input']))} / {money(per(split['output']))}",
        f"{(cached / tokens_in * 100) if tokens_in else 0:.1f}%",
        f"{statistics.median(lat):.2f} s" if lat else "n/a",
        f"{statistics.median(wall):.0f} s (max {max(wall):.0f})" if wall else "n/a",
        str(sum(x["switches"] for x in s)),
        str(sum(x["calls"] for x in s)),
        f"{money(live)} / {money(per(live))}",
    ]


HEAD = ["Config", "Passed/total", "Total cost", "Cost per passed task",
        "…split: cached in / uncached in / output", "Cache hit rate",
        "Median latency per LLM call", "Wall clock per task (median)", "Switches", "LLM calls",
        "At OpenRouter's 2026-12-12 price: total / per passed"]


def table(basis: str) -> str:
    lines = ["| " + " | ".join(HEAD) + " |", "|" + "---|" * len(HEAD)]
    for c in ("A", "B", "Best"):
        r = row(c, basis)
        if r:
            lines.append("| " + " | ".join(r) + " |")
    return "\n".join(lines)


def per_task() -> str:
    lines = ["| Task | A | B | Best | Best model mix (calls) | Best switches |", "|---|---|---|---|---|---|"]
    for t in HELDOUT:
        cells = []
        best = None
        for c in ("A", "B", "Best"):
            p = REPO / "runs" / c / t / "summary.json"
            if not p.exists():
                cells.append("not run")
                continue
            x = json.loads(p.read_text(encoding="utf-8"))
            mark = ("pass" if x["passed"] else "fail") + (" (agent timeout)" if x["exception"] == "AgentTimeoutError" else f" ({x['exception']})" if x["exception"] else "")
            cells.append(f"{mark}, {money(x['cost_list_usd'])} list, {x['calls']} calls")
            if c == "Best":
                best = x
        mix = ", ".join(f"{k.split('/')[-1]} {v}" for k, v in (best or {}).get("model_mix", {}).items()) or "n/a"
        lines.append(f"| {t} | " + " | ".join(cells) + f" | {mix} | {best['switches'] if best else 'n/a'} |")
    return "\n".join(lines)


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    print("At list prices (the basis the policy decides on):\n")
    print(table("list"))
    print("\nAt prices actually paid (NVIDIA free tier = $0):\n")
    print(table("paid"))
    print("\nPer task:\n")
    print(per_task())
