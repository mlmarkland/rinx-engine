"""PR-21a: ARM geography scope — validation and voter_registration WHERE clauses."""
from __future__ import annotations

import re
from typing import Any

from voter_features_sql import _sql_literal

CD_RE = re.compile(r"^([A-Z]{2})-(\d{2})$")


def parse_cd_id(cd_id: str) -> tuple[str, str]:
    match = CD_RE.match(cd_id or "")
    if not match:
        raise ValueError(f"Invalid cdId: {cd_id}")
    return match.group(1), match.group(2)


def normalize_arm_geography(geography: dict[str, Any] | None) -> dict[str, Any]:
    geo = geography or {}
    counties = [
        str(c).strip().upper()
        for c in (geo.get("counties") or [])
        if str(c).strip()
    ]
    precincts: list[dict[str, str]] = []
    for item in geo.get("precincts") or []:
        if isinstance(item, dict):
            county = str(item.get("county") or "").strip().upper()
            precinct = str(item.get("precinct") or "").strip()
            if county and precinct:
                precincts.append({"county": county, "precinct": precinct})
        elif str(item).strip():
            raise ValueError(
                "Legacy precinct string requires geography.counties with exactly one county"
            )
    state = str(geo.get("state") or "NC").strip().upper()
    return {"state": state, "counties": counties, "precincts": precincts}


def normalize_precincts(geo: dict[str, Any]) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for item in geo.get("precincts") or []:
        if isinstance(item, dict):
            county = str(item.get("county") or "").strip().upper()
            precinct = str(item.get("precinct") or "").strip()
            if county and precinct:
                out.append((county, precinct))
    counties = [str(c).strip().upper() for c in (geo.get("counties") or []) if str(c).strip()]
    for item in geo.get("precincts") or []:
        if not isinstance(item, dict) and str(item).strip():
            if len(counties) != 1:
                raise ValueError(
                    "Legacy precinct string requires exactly one county in geography.counties"
                )
            out.append((counties[0], str(item).strip()))
    return out


def has_geo_constraints(geo: dict[str, Any]) -> bool:
    return bool(geo.get("counties") or normalize_precincts(geo))


def build_vr_geo_clauses(geography: dict[str, Any] | None) -> list[str]:
    geo = normalize_arm_geography(geography)
    clauses: list[str] = []
    if geo["counties"]:
        literals = ", ".join(_sql_literal(c) for c in geo["counties"])
        clauses.append(f"UPPER(TRIM(vr.county_desc)) IN ({literals})")
    precinct_pairs = normalize_precincts(geo)
    if precinct_pairs:
        pair_clauses = [
            f"(UPPER(TRIM(vr.county_desc)) = {_sql_literal(county)} "
            f"AND TRIM(vr.precinct_abbrv) = {_sql_literal(precinct)})"
            for county, precinct in precinct_pairs
        ]
        clauses.append("(" + " OR ".join(pair_clauses) + ")")
    return clauses


def counties_touched_by_geo(geo: dict[str, Any]) -> set[str]:
    touched = set(geo.get("counties") or [])
    for county, _precinct in normalize_precincts(geo):
        touched.add(county)
    return touched


def load_counties_by_cd() -> dict[str, list[str]]:
    from arm_meta import load_counties_by_cd as _load

    return _load()


def validate_arm_geography(
    geography: dict[str, Any] | None,
    districts: list[str],
    *,
    counties_by_cd: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    """Normalize and validate ARM geography against strike-list districts (Q2 binding)."""
    geo = normalize_arm_geography(geography)
    if geo["state"] != "NC":
        raise ValueError(f"State {geo['state']} not live for ARM")

    cd_nums: list[str] = []
    for cd_id in districts:
        state, cd_num = parse_cd_id(cd_id)
        if state != "NC":
            raise ValueError(f"District {cd_id} outside NC live registry")
        cd_nums.append(cd_num)

    if not has_geo_constraints(geo):
        return geo

    if not counties_by_cd:
        return geo

    touched = counties_touched_by_geo(geo)
    by_cd = {
        cd_num: {c.upper() for c in (counties_by_cd.get(cd_num) or [])}
        for cd_num in cd_nums
    }
    union_allowed: set[str] = set()
    for allowed in by_cd.values():
        union_allowed |= allowed

    for county in touched:
        if county not in union_allowed:
            raise ValueError(f"County {county} is not in strike-list districts")

    for cd_num in cd_nums:
        allowed = by_cd.get(cd_num) or set()
        if not allowed:
            raise ValueError(f"No county map for CD-{cd_num}")
        if not touched & allowed:
            raise ValueError(
                f"Geo must incl ≥1 county per district; missing {geo['state']}-{cd_num}"
            )

    return geo