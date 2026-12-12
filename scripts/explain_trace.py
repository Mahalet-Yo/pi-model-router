"""Explain one routing decision from a collected trace, in plain words.
    python scripts/explain_trace.py traces/<task>.jsonl <seq>
Prints the model chosen, the rule that decided, the stay/switch estimates, what a switch would
lose, and what the call actually used and cost."""
import json
import sys


def main(path: str, seq: int) -> None:
    recs = [json.loads(l) for l in open(path, encoding="utf8") if l.strip()]
    d = next((r for r in recs if r.get("type") == "decision" and r.get("seq") == seq), None)
    if d is None:
        sys.exit(f"no decision with seq {seq} in {path}")
    eng = (d.get("engine") or {}).get("output") or {}
    sig = ((d.get("engine") or {}).get("inputs") or {}).get("signals") or {}
    frm, to = d.get("from") or {}, d.get("to") or {}
    print(f"decision {seq} ({d.get('reason')}, policy {d.get('policy_version')})")
    print(f"  from {frm.get('model')} -> to {to.get('model')} effort {to.get('effort')}; switched={d.get('switched')}")
    print(f"  deciding rule: {d.get('rule')}   all rules applied: {', '.join(d.get('rules') or [])}")
    print(f"  engine said: {eng.get('model')} ({eng.get('rationale')})")
    print("  signals: " + ", ".join(f"{k}={sig[k]}" for k in
          ("has_edited", "failed_command", "failing_tests", "repeated_edit", "no_progress", "calls_since_edit", "prompt_tokens_est") if k in sig))
    est = d.get("estimate")
    if isinstance(est, str):
        print(f"  estimate: {est}")
    elif isinstance(est, dict):
        for side in ("stay", "switch"):
            e = est.get(side)
            if e:
                print(f"  {side:6}: {e.get('model')} cache={e.get('cache')} warm={e.get('warm_tokens')} "
                      f"uncached={e.get('uncached_tokens')} -> ${e.get('usd', 0):.6f}")
    if d.get("lost"):
        print(f"  a switch loses: {json.dumps(d['lost'])}")
    u = d.get("actual_usage")
    if u:
        print(f"  actual: input {u['input']}, cached {u['cacheRead']}, output {u['output']}; "
              f"${d.get('actual_cost_at_basis_usd') or 0:.6f} at list prices "
              f"(estimate ${d.get('chosen_estimate_usd') or 0:.6f}), paid ${d.get('actual_cost_paid_usd') or 0:.6f}")
    print(f"  spent before this call: ${d.get('spent_before_usd') or 0:.4f}; task outcome: {d.get('task_outcome')}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], int(sys.argv[2]))
