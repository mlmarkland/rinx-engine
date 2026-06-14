#!/usr/bin/env python3
"""PR-21b: Run Tier B COI suggestion engine for a live state.

Usage:
  python scripts/run-coi-tier-b.py --state NC
  python scripts/run-coi-tier-b.py --state NC --persist
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API_DIR = ROOT / "services" / "targeting-api"
sys.path.insert(0, str(API_DIR))

from coi_tier_b import persist_tier_b_run, run_tier_b  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Tier B COI suggestion engine")
    parser.add_argument("--state", default="NC", help="State code (live states only)")
    parser.add_argument("--persist", action="store_true", help="Replace pending suggestions in Aurora")
    parser.add_argument("--output", help="Optional JSON report path")
    args = parser.parse_args()

    report = run_tier_b(args.state)
    payload = {
        "ok": True,
        "stateCode": report.state_code,
        "runId": report.run_id,
        "edgeCount": report.edge_count,
        "suggestionCount": len(report.suggestions),
        "notes": report.notes,
        "suggestions": report.suggestions,
    }

    if args.persist:
        saved = persist_tier_b_run(report)
        payload["persisted"] = saved

    text = json.dumps(payload, indent=2)
    if args.output:
        Path(args.output).write_text(text + "\n", encoding="utf-8")
        print(f"Wrote {args.output}")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())