"""PR-20c: State registry for Segment Engine filter DSL and /meta."""
from __future__ import annotations

from typing import Any

from nc_history_config import ALL_GENERALS, MODELED_PRIMARIES, TRUMP_GENERALS

FEATURE_SET = "pr-12-nc-history"
BAND_SCHEMA_VERSION = 1
FILTER_VERSION = 2

NC_CDS = [f"{i:02d}" for i in range(1, 15)]
LATEST_PRIMARY_NC = "03/03/2026 PRIMARY"
TRUMP_2024_GENERAL = "11/05/2024 GENERAL"

STATES: dict[str, dict[str, Any]] = {
    "NC": {
        "live": True,
        "geo": {
            "county": "county_desc",
            "precinct": "precinct_abbrv",
            "precinctLabel": "precinct_desc",
            "vtd": "vtd_abbrv",
            "cd": "cong_dist_abbrv",
        },
        "elections": {
            "modeledPrimaries": list(MODELED_PRIMARIES),
            "trumpGenerals": list(TRUMP_GENERALS),
            "allGenerals": list(ALL_GENERALS),
            "latestPrimary": LATEST_PRIMARY_NC,
        },
        "minUnitVoters": 30,
        "congressionalDistricts": NC_CDS,
    },
}


def live_states() -> dict[str, dict[str, Any]]:
    return {code: cfg for code, cfg in STATES.items() if cfg.get("live")}


def require_live_state(state: str) -> dict[str, Any]:
    code = (state or "").strip().upper()
    cfg = STATES.get(code)
    if not cfg:
        raise ValueError(f"Unknown state: {state}")
    if not cfg.get("live"):
        raise ValueError(f"State {code} is not live — voter data not ingested")
    return cfg


def default_studio_elections(state: str = "NC") -> dict[str, list[dict[str, Any]]]:
    """Studio default: voted latest primary with REP ballot (ON)."""
    cfg = require_live_state(state)
    latest = cfg["elections"]["latestPrimary"]
    return {
        "all": [
            {
                "electionDesc": latest,
                "voted": True,
                "votedParty": ["REP"],
            }
        ],
        "any": [],
        "none": [],
    }