"""PR-20c smoke — primary fighters in NC-03 via staff segments API."""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

API = os.environ.get("RINX_API", "https://api.rinx.win").rstrip("/")
STAFF_KEY = os.environ.get("RINX_STAFF_API_KEY", "").strip()


def _post(path: str, body: dict) -> dict:
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        f"{API}{path}",
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-RINX-STAFF-KEY": STAFF_KEY,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> None:
    if not STAFF_KEY:
        print("Set RINX_STAFF_API_KEY", file=sys.stderr)
        sys.exit(1)

    filter_doc = {
        "version": 2,
        "state": "NC",
        "featureSet": "pr-12-nc-history",
        "bandSchemaVersion": 1,
        "geography": {"congressionalDistricts": ["03"]},
        "registration": {"status": ["A"], "party": ["REP", "UNA"]},
        "elections": {
            "all": [
                {
                    "electionDesc": "03/03/2026 PRIMARY",
                    "voted": True,
                    "votedParty": ["REP"],
                }
            ]
        },
        "features": {
            "all": [{"field": "primaryFighter", "op": "eq", "value": 1}]
        },
        "output": {"columnSet": "walk_list", "maxRows": 100},
    }

    meta_req = urllib.request.Request(
        f"{API}/v1/staff/segments/meta",
        headers={"X-RINX-STAFF-KEY": STAFF_KEY},
    )
    with urllib.request.urlopen(meta_req, timeout=60) as resp:
        meta = json.loads(resp.read().decode("utf-8"))
    assert meta.get("featureFields"), "meta missing featureFields (deploy PR-20c?)"
    print("OK meta filterVersion=", meta.get("filterVersion"), "featureSet=", meta.get("featureSet"))

    preview = _post("/v1/staff/segments/preview", {"filter": filter_doc, "role": "studio"})
    count = int(preview.get("count") or 0)
    print("OK preview count=", count, "featureSet=", preview.get("featureSet"))
    if count < 1000:
        raise SystemExit(f"expected >1000 primary fighters in NC-03, got {count}")
    if preview.get("byPrecinct"):
        top = preview["byPrecinct"][0]
        print("OK top precinct", top.get("county"), top.get("precinct"), top.get("count"))

    print("PR-20c smoke passed")


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as exc:
        print(exc.read().decode("utf-8", errors="replace"), file=sys.stderr)
        raise SystemExit(1) from exc