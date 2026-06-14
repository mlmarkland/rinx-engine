"""PR-21a-4: Public ARM geography meta for www county/precinct pickers."""
from __future__ import annotations

from typing import Any

from state_registry import NC_CDS, live_states

GEO_HELP = (
    "Select counties within your strike-list districts. "
    "Precinct: COUNTY|PRECINCT per line."
)


def load_counties_by_cd() -> dict[str, list[str]]:
    """County lists keyed by CD number (e.g. ``03``). Empty when Aurora unavailable."""
    try:
        from cluster import feature_backend

        if feature_backend() != "aurora":
            return {}
        from segment_engine import _build_counties_by_cd

        return _build_counties_by_cd()
    except Exception:
        return {}


def build_arm_public_meta(
    counties_by_cd: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    nc = live_states().get("NC", {})
    if counties_by_cd is None:
        counties_by_cd = load_counties_by_cd()
    return {
        "state": "NC",
        "congressionalDistricts": nc.get("congressionalDistricts", NC_CDS),
        "countiesByCd": counties_by_cd,
        "precinctLabel": "Precinct",
        "geoHelp": GEO_HELP,
    }