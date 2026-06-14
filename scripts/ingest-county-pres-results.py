#!/usr/bin/env python3
"""PR-21b: Ingest county Trump pres results (2020 + 2024) for live states.

Usage:
  python scripts/ingest-county-pres-results.py --state NC --input data/reference/medsl/countypres_2000-2024.tab
  python scripts/ingest-county-pres-results.py --state NC --input ... --apply-db --output data/reference/county-pres/NC.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API_DIR = ROOT / "services" / "targeting-api"
sys.path.insert(0, str(API_DIR))

from county_pres_results import export_json, ingest_state_from_medsl, upsert_rows  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Ingest county Trump pres results (2020/2024)")
    parser.add_argument("--state", default="NC", help="State code (live states only for now)")
    parser.add_argument("--input", required=True, help="Path to MEDSL countypres TSV/CSV")
    parser.add_argument("--output", help="Optional JSON export path")
    parser.add_argument("--apply-db", action="store_true", help="Upsert into reference.county_pres_results")
    parser.add_argument("--no-wikipedia", action="store_true", help="Skip Wikipedia adjudication fallback")
    args = parser.parse_args()

    path = Path(args.input)
    if not path.is_file():
        print(f"Input file not found: {path}", file=sys.stderr)
        return 1

    report = ingest_state_from_medsl(
        path,
        state_code=args.state,
        repo_root=ROOT,
        use_wikipedia=not args.no_wikipedia,
    )
    payload = export_json(report)

    if args.output:
        out = Path(args.output)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"Wrote {out}")

    if args.apply_db:
        result = upsert_rows(report, medsl_file_path=str(path))
        payload["db"] = result
        print(json.dumps(result, indent=2))

    print(
        f"OK {args.state}: {payload['rowCount']} rows, "
        f"wikipedia_fallback={payload['wikipediaFallbackRows']}, "
        f"conflicts={bool(payload['countyConflicts'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())