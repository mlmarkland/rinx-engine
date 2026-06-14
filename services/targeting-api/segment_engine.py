"""PR-20a/20c: Segment Engine — filter DSL → SQL for NC voter preview/pull."""
from __future__ import annotations

import os
import re
from typing import Any

from nc_history_config import (
    ALL_GENERALS,
    MODELED_PRIMARIES,
    STUDIO_ELECTIONS,
    STUDIO_GENERAL_ELECTIONS,
    STUDIO_PRIMARY_ELECTIONS,
)
from staff_ops import query_sql, staff_ops_enabled
from state_registry import (
    BAND_SCHEMA_VERSION,
    FEATURE_SET,
    FILTER_VERSION,
    NC_CDS,
    default_studio_elections,
    live_states,
    require_live_state,
)
from feature_adjudication import prepare_filter
from voter_features_sql import (
    FEATURE_FIELD_META,
    build_active_select_from_filtered,
    build_active_select_for_segment,
    build_feature_where_clauses,
    build_filtered_feature_prefix,
    build_voter_scored_ctes,
    uses_full_feature_cte,
)

KNOWN_ELECTIONS = tuple(dict.fromkeys((*MODELED_PRIMARIES, *ALL_GENERALS)))
PARTY_CODES = ("REP", "DEM", "UNA", "LIB", "CST")
STATUS_ACTIVE = "A"

CAP_STUDIO = 5_000
CAP_API = 50_000

WALK_LIST_COLUMNS: dict[str, str] = {
    "ncid": "vr.ncid",
    "last_name": "vr.last_name",
    "first_name": "vr.first_name",
    "res_street_address": "vr.res_street_address",
    "res_city_desc": "vr.res_city_desc",
    "zip_code": "vr.zip_code",
    "county_desc": "vr.county_desc",
    "precinct_abbrv": "vr.precinct_abbrv",
    "precinct_desc": "vr.precinct_desc",
    "vtd_abbrv": "vr.vtd_abbrv",
    "cong_dist_abbrv": "vr.cong_dist_abbrv",
    "party_cd": "vr.party_cd",
    "voter_status_desc": "vr.voter_status_desc",
    "full_phone_number": "vr.full_phone_number",
    "registr_dt": "vr.registr_dt",
}

BRIEF_COLUMNS: dict[str, str] = {
    "county_desc": "TRIM(vr.county_desc)",
    "precinct_abbrv": "TRIM(vr.precinct_abbrv)",
    "precinct_desc": "TRIM(vr.precinct_desc)",
    "party_cd": "vr.party_cd",
    "voter_count": "COUNT(DISTINCT vr.ncid)",
}

COLUMN_SETS: dict[str, dict[str, str]] = {
    "walk_list": WALK_LIST_COLUMNS,
    "brief": BRIEF_COLUMNS,
}


def segment_engine_enabled() -> bool:
    return staff_ops_enabled()


def _sql_literal(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def _normalize_cd(cd: str, *, state_cfg: dict[str, Any]) -> str:
    raw = str(cd).strip().upper()
    if re.match(r"^[A-Z]{2}-\d{1,2}$", raw):
        return raw.split("-", 1)[1].zfill(2)
    if re.match(r"^\d{1,2}$", raw):
        num = raw.zfill(2)
    else:
        raise ValueError(f"Invalid congressional district: {cd}")
    allowed = state_cfg.get("congressionalDistricts") or []
    if allowed and num not in allowed:
        raise ValueError(f"Unknown congressional district: {cd}")
    return num


def _filter_version(filter_doc: dict[str, Any]) -> int:
    return int(filter_doc.get("version") or 1)


def _static_elections() -> set[str]:
    return set(KNOWN_ELECTIONS)


def _known_elections_dynamic() -> set[str]:
    rows = query_sql(
        "SELECT DISTINCT election_desc FROM voter_history "
        "WHERE election_desc IS NOT NULL ORDER BY election_desc LIMIT 500"
    )
    dynamic = {str(r["election_desc"]) for r in rows if r.get("election_desc")}
    return _static_elections() | dynamic


def _normalize_precincts(geo: dict[str, Any]) -> list[tuple[str, str]]:
    """Return list of (county, precinct) pairs from v2 objects or legacy strings."""
    out: list[tuple[str, str]] = []
    raw = geo.get("precincts") or []
    for item in raw:
        if isinstance(item, dict):
            county = str(item.get("county") or "").strip().upper()
            precinct = str(item.get("precinct") or "").strip()
            if county and precinct:
                out.append((county, precinct))
        elif str(item).strip():
            precinct = str(item).strip()
            counties = [
                str(c).strip().upper()
                for c in (geo.get("counties") or [])
                if str(c).strip()
            ]
            if len(counties) != 1:
                raise ValueError(
                    "Legacy precinct string requires exactly one county in geography.counties"
                )
            out.append((counties[0], precinct))
    return out


def _has_geo_constraints(geo: dict[str, Any]) -> bool:
    precinct_pairs = _normalize_precincts(geo) if geo.get("precincts") else []
    return bool(
        geo.get("congressionalDistricts")
        or geo.get("counties")
        or geo.get("vtds")
        or precinct_pairs
    )


def validate_filter(filter_doc: dict[str, Any], *, role: str = "studio") -> list[str]:
    warnings: list[str] = []
    state = (filter_doc.get("state") or "NC").upper()
    state_cfg = require_live_state(state)

    geo = filter_doc.get("geography") or {}
    analyst_override = bool(filter_doc.get("analystOverride"))

    try:
        precinct_pairs = _normalize_precincts(geo)
    except ValueError:
        raise

    if geo.get("geoPresetId"):
        warnings.append("geoPresetId not yet implemented (PR-21b)")
    if not _has_geo_constraints(geo):
        if not analyst_override or role != "analyst":
            raise ValueError("At least one geographic constraint required")

    for cd in geo.get("congressionalDistricts") or []:
        _normalize_cd(cd, state_cfg=state_cfg)

    elections = filter_doc.get("elections") or {}
    has_election_rules = any(elections.get(b) for b in ("all", "any", "none"))
    if has_election_rules:
        known = _static_elections()
        unknown: list[str] = []
        for bucket in ("all", "any", "none"):
            for rule in elections.get(bucket) or []:
                desc = (rule.get("electionDesc") or "").strip()
                if not desc:
                    raise ValueError(f"elections.{bucket} rule missing electionDesc")
                if desc not in known:
                    unknown.append(desc)
        if unknown:
            known = _known_elections_dynamic()
            for desc in unknown:
                if desc not in known:
                    sample = sorted(known)[:8]
                    raise ValueError(
                        f"Unknown electionDesc: {desc}. Examples: {', '.join(sample)}"
                    )

    features = filter_doc.get("features") or {}
    if features:
        build_feature_where_clauses(features)

    output = filter_doc.get("output") or {}
    column_set = (output.get("columnSet") or "walk_list").strip()
    if column_set not in COLUMN_SETS:
        raise ValueError(f"columnSet {column_set!r} not supported")

    max_rows = int(output.get("maxRows") or CAP_STUDIO)
    cap = CAP_API if role == "analyst" else CAP_STUDIO
    if max_rows > cap:
        warnings.append(f"maxRows clipped from {max_rows} to {cap}")

    version = _filter_version(filter_doc)
    if version > FILTER_VERSION:
        warnings.append(f"Filter version {version} newer than engine ({FILTER_VERSION})")

    if precinct_pairs and geo.get("vtds"):
        warnings.append("Both precincts and vtds set — vtds are internal; prefer precincts")

    return warnings


def _build_counties_by_cd() -> dict[str, list[str]]:
    rows = query_sql(
        "SELECT DISTINCT TRIM(county_desc) AS county_desc, "
        "LPAD(TRIM(cong_dist_abbrv), 2, '0') AS cd "
        "FROM voter_registration "
        "WHERE county_desc IS NOT NULL AND TRIM(county_desc) <> '' "
        "AND cong_dist_abbrv IS NOT NULL AND TRIM(cong_dist_abbrv) <> '' "
        "ORDER BY 1"
    )
    by_cd: dict[str, set[str]] = {}
    for row in rows:
        county = str(row.get("county_desc") or "").strip()
        cd = str(row.get("cd") or "").strip()
        if not county or not cd:
            continue
        by_cd.setdefault(cd, set()).add(county)
    return {cd: sorted(names) for cd, names in sorted(by_cd.items())}


def build_meta() -> dict[str, Any]:
    counties = query_sql(
        "SELECT DISTINCT TRIM(county_desc) AS county_desc "
        "FROM voter_registration "
        "WHERE county_desc IS NOT NULL AND TRIM(county_desc) <> '' "
        "ORDER BY 1"
    )
    elections_list = list(STUDIO_ELECTIONS)
    counties_by_cd = _build_counties_by_cd()

    nc = live_states().get("NC", {})
    return {
        "filterVersion": FILTER_VERSION,
        "featureSet": FEATURE_SET,
        "bandSchemaVersion": BAND_SCHEMA_VERSION,
        "state": "NC",
        "states": live_states(),
        "congressionalDistricts": nc.get("congressionalDistricts", NC_CDS),
        "counties": [r["county_desc"] for r in counties if r.get("county_desc")],
        "countiesByCd": counties_by_cd,
        "elections": elections_list,
        "electionGroups": {
            "primaries": list(STUDIO_PRIMARY_ELECTIONS),
            "generals": list(STUDIO_GENERAL_ELECTIONS),
        },
        "partyCodes": list(PARTY_CODES),
        "statusCodes": [{"code": "A", "label": "Active"}],
        "featureFields": FEATURE_FIELD_META,
        "bandPresets": [
            {
                "id": "primaryFighter",
                "label": "Primary fighter",
                "note": "≥ 4 of 6 modeled even-year GOP primaries",
                "rules": [{"field": "primaryFighter", "op": "eq", "value": 1}],
            },
            {
                "id": "highPropensity",
                "label": "High propensity",
                "note": "Primary propensity ≥ 67% (4/6 primaries)",
                "rules": [{"field": "primaryPropensityRaw", "op": "gte", "value": 0.667}],
            },
            {
                "id": "mediumPropensity",
                "label": "Medium propensity",
                "note": "Primary propensity ≥ 33% (2/6 primaries)",
                "rules": [{"field": "primaryPropensityRaw", "op": "gte", "value": 0.333}],
            },
            {
                "id": "highLoyalty",
                "label": "High GOP loyalty",
                "note": "Composite loyalty ≥ 0.7",
                "rules": [{"field": "gopLoyaltyComposite", "op": "gte", "value": 0.7}],
            },
            {
                "id": "trumpLoyal",
                "label": "Trump-cycle loyal",
                "note": "REP general participation ≥ 0.7",
                "rules": [{"field": "trumpGeneralLoyalty", "op": "gte", "value": 0.7}],
            },
            {
                "id": "trump2024Rep",
                "label": "Trump 2024 REP ballot",
                "note": "Voted REP in 11/05/2024 GENERAL",
                "rules": [{"field": "trump2024BallotRepShare", "op": "gte", "value": 1}],
            },
        ],
        "defaultElections": default_studio_elections("NC"),
        "caps": {"studio": CAP_STUDIO, "api": CAP_API},
        "columnSets": list(COLUMN_SETS.keys()),
    }


def _election_exists_sql(rule: dict[str, Any], *, negate: bool = False) -> str:
    desc = _sql_literal((rule.get("electionDesc") or "").strip())
    voted = rule.get("voted")
    parties = rule.get("votedParty") or []

    if voted is False:
        return (
            f"NOT EXISTS (SELECT 1 FROM voter_history vh "
            f"WHERE vh.ncid = vr.ncid AND vh.election_desc = {desc})"
        )

    inner = [f"vh.ncid = vr.ncid", f"vh.election_desc = {desc}"]
    if parties:
        party_literals = ", ".join(_sql_literal(str(p).strip()) for p in parties)
        inner.append(f"NULLIF(TRIM(vh.voted_party_cd), '') IN ({party_literals})")
    clause = f"EXISTS (SELECT 1 FROM voter_history vh WHERE {' AND '.join(inner)})"
    return f"NOT ({clause})" if negate else clause


def _build_base_where(filter_doc: dict[str, Any], *, include_elections: bool = True) -> list[str]:
    clauses: list[str] = ["vr.ncid IS NOT NULL"]
    state_cfg = require_live_state((filter_doc.get("state") or "NC").upper())

    geo = filter_doc.get("geography") or {}
    cds = [
        _normalize_cd(cd, state_cfg=state_cfg)
        for cd in (geo.get("congressionalDistricts") or [])
    ]
    if cds:
        literals = ", ".join(_sql_literal(c) for c in cds)
        clauses.append(f"LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') IN ({literals})")

    counties = [str(c).strip().upper() for c in (geo.get("counties") or []) if str(c).strip()]
    if counties:
        literals = ", ".join(_sql_literal(c) for c in counties)
        clauses.append(f"UPPER(TRIM(vr.county_desc)) IN ({literals})")

    precinct_pairs = _normalize_precincts(geo)
    if precinct_pairs:
        pair_clauses = [
            f"(UPPER(TRIM(vr.county_desc)) = {_sql_literal(county)} "
            f"AND TRIM(vr.precinct_abbrv) = {_sql_literal(precinct)})"
            for county, precinct in precinct_pairs
        ]
        clauses.append("(" + " OR ".join(pair_clauses) + ")")

    vtds = [str(v).strip() for v in (geo.get("vtds") or []) if str(v).strip()]
    if vtds:
        literals = ", ".join(_sql_literal(v) for v in vtds)
        clauses.append(f"TRIM(vr.vtd_abbrv) IN ({literals})")

    reg = filter_doc.get("registration") or {}
    statuses = reg.get("status")
    if statuses is None:
        clauses.append(f"vr.status_cd = {_sql_literal(STATUS_ACTIVE)}")
    elif statuses:
        literals = ", ".join(_sql_literal(str(s)) for s in statuses)
        clauses.append(f"vr.status_cd IN ({literals})")

    parties = reg.get("party")
    if parties:
        literals = ", ".join(_sql_literal(str(p)) for p in parties)
        clauses.append(f"vr.party_cd IN ({literals})")

    if reg.get("gender"):
        literals = ", ".join(_sql_literal(str(g)) for g in reg["gender"])
        clauses.append(f"vr.gender_code IN ({literals})")

    if reg.get("ageMin") is not None:
        clauses.append(f"vr.age_at_year_end >= {int(reg['ageMin'])}")
    if reg.get("ageMax") is not None:
        clauses.append(f"vr.age_at_year_end <= {int(reg['ageMax'])}")

    if include_elections:
        elections = filter_doc.get("elections") or {}
        all_rules = elections.get("all") or []
        if _election_rules_batchable(all_rules):
            clauses.append(_build_election_exists_batch_clause(all_rules))
        else:
            for rule in all_rules:
                clauses.append(_election_exists_sql(rule))
        if elections.get("any"):
            any_parts = [_election_exists_sql(rule) for rule in elections["any"]]
            clauses.append("(" + " OR ".join(any_parts) + ")")
        for rule in elections.get("none") or []:
            clauses.append(_election_exists_sql(rule, negate=True))

    return clauses


def _build_registration_where(filter_doc: dict[str, Any]) -> list[str]:
    return _build_base_where(filter_doc, include_elections=True)


def _election_rule_cte(rule: dict[str, Any], *, idx: int, source_alias: str) -> tuple[str, str]:
    name = f"elec_{idx}"
    desc = _sql_literal((rule.get("electionDesc") or "").strip())
    voted = rule.get("voted")
    parties = rule.get("votedParty") or []

    if voted is False:
        cte = f"""
{name} AS (
  SELECT s.ncid
  FROM {source_alias} s
  WHERE NOT EXISTS (
    SELECT 1 FROM voter_history vh
    WHERE vh.ncid = s.ncid AND vh.election_desc = {desc}
  )
)"""
        return cte, name

    inner = [f"vh.ncid = s.ncid", f"vh.election_desc = {desc}"]
    party_clause = ""
    if parties:
        party_literals = ", ".join(_sql_literal(str(p).strip()) for p in parties)
        party_clause = f" AND NULLIF(TRIM(vh.voted_party_cd), '') IN ({party_literals})"
    cte = f"""
{name} AS (
  SELECT DISTINCT s.ncid
  FROM {source_alias} s
  INNER JOIN voter_history vh ON vh.ncid = s.ncid
    AND vh.election_desc = {desc}{party_clause}
)"""
    return cte, name


def _election_rules_batchable(rules: list[dict[str, Any]]) -> bool:
    if not rules:
        return False
    party_key: tuple[str, ...] | None = None
    for rule in rules:
        if rule.get("voted") is not True:
            return False
        key = tuple(str(p).strip() for p in (rule.get("votedParty") or []))
        if party_key is None:
            party_key = key
        elif key != party_key:
            return False
    return True


def _build_election_batch_cte(
    rules: list[dict[str, Any]], *, source_alias: str
) -> tuple[list[str], str]:
    desc_literals = ", ".join(
        _sql_literal((rule.get("electionDesc") or "").strip()) for rule in rules
    )
    party_clause = ""
    parties = rules[0].get("votedParty") or []
    if parties:
        party_literals = ", ".join(_sql_literal(str(p).strip()) for p in parties)
        party_clause = f" AND NULLIF(TRIM(vh.voted_party_cd), '') IN ({party_literals})"
    need = len(rules)
    cte = f"""
election_all AS (
  SELECT vh.ncid
  FROM voter_history vh
  INNER JOIN {source_alias} s ON s.ncid = vh.ncid
  WHERE vh.election_desc IN ({desc_literals}){party_clause}
  GROUP BY vh.ncid
  HAVING COUNT(DISTINCT vh.election_desc) = {need}
)"""
    return [cte], "election_all"


def _build_election_exists_batch_clause(rules: list[dict[str, Any]]) -> str:
    desc_literals = ", ".join(
        _sql_literal((rule.get("electionDesc") or "").strip()) for rule in rules
    )
    party_clause = ""
    parties = rules[0].get("votedParty") or []
    if parties:
        party_literals = ", ".join(_sql_literal(str(p).strip()) for p in parties)
        party_clause = f" AND NULLIF(TRIM(vh.voted_party_cd), '') IN ({party_literals})"
    need = len(rules)
    return (
        "vr.ncid IN ("
        "SELECT vh.ncid FROM voter_history vh "
        f"WHERE vh.election_desc IN ({desc_literals}){party_clause} "
        f"GROUP BY vh.ncid HAVING COUNT(DISTINCT vh.election_desc) = {need}"
        ")"
    )


def _build_election_cte_chain(filter_doc: dict[str, Any]) -> tuple[list[str], str]:
    """Return (cte_sql_parts, final_alias) for election rules scoped to filtered voters."""
    elections = filter_doc.get("elections") or {}
    all_rules = elections.get("all") or []
    if _election_rules_batchable(all_rules):
        return _build_election_batch_cte(all_rules, source_alias="filtered")
    ctes: list[str] = []
    alias = "filtered"
    idx = 0
    for rule in all_rules:
        cte, alias = _election_rule_cte(rule, idx=idx, source_alias=alias)
        ctes.append(cte)
        idx += 1
    if elections.get("any") or elections.get("none"):
        raise ValueError("elections.any/none with feature filters not yet supported — use elections.all")
    return ctes, alias


def _registration_where_sql(filter_doc: dict[str, Any]) -> str:
    return " AND ".join(_build_registration_where(filter_doc))


def _base_where_sql(filter_doc: dict[str, Any]) -> str:
    return " AND ".join(_build_base_where(filter_doc, include_elections=False))


def _uses_features(filter_doc: dict[str, Any]) -> bool:
    return bool(filter_doc.get("features"))


def _uses_full_feature_cte(filter_doc: dict[str, Any]) -> bool:
    return _uses_features(filter_doc) and uses_full_feature_cte(filter_doc.get("features"))


def _build_sql(filter_doc: dict[str, Any], body: str) -> str:
    """Wrap SELECT body; scopes history joins to registration-filtered voters."""
    features = filter_doc.get("features")

    if not features:
        reg_sql = _registration_where_sql(filter_doc)
        return body.replace("/*FROM*/", "FROM voter_registration vr").replace(
            "/*WHERE*/", f"WHERE {reg_sql}"
        )

    base_sql = _base_where_sql(filter_doc)
    election_ctes, election_alias = _build_election_cte_chain(filter_doc)

    if _uses_full_feature_cte(filter_doc):
        election_block = ",\n".join(election_ctes) + (",\n" if election_ctes else "")
        feature_where = build_feature_where_clauses(features)
        extra = f" AND {' AND '.join(feature_where)}" if feature_where else ""
        election_join = (
            f"INNER JOIN {election_alias} ON {election_alias}.ncid = vr.ncid "
            if election_ctes
            else ""
        )
        scope_join = (
            f"INNER JOIN {election_alias} ON {election_alias}.ncid = vr.ncid"
            if election_ctes
            else ""
        )
        scored_ctes = build_voter_scored_ctes(
            active_cte_sql=build_active_select_from_filtered(scope_join=scope_join)
        ).strip()
        return f"""
WITH filtered AS (
  SELECT vr.*
  FROM voter_registration vr
  WHERE {base_sql}
),
{election_block}{scored_ctes}
{body.replace("/*FROM*/", f"FROM filtered vr {election_join}JOIN voter_scored vs ON vs.ncid = vr.ncid").replace("/*WHERE*/", f"WHERE TRUE{extra}")}
"""

    prefix, joins = build_filtered_feature_prefix(
        base_sql,
        features,
        election_ctes=election_ctes,
        election_source_alias=election_alias,
    )
    return (
        prefix
        + "\n"
        + body.replace("/*FROM*/", f"FROM filtered vr {joins}").replace("/*WHERE*/", "WHERE TRUE")
    )


def _effective_max_rows(filter_doc: dict[str, Any], role: str) -> int:
    output = filter_doc.get("output") or {}
    requested = int(output.get("maxRows") or CAP_STUDIO)
    cap = CAP_API if role == "analyst" else CAP_STUDIO
    return min(max(1, requested), cap)


def _preview_include_breakdown(filter_doc: dict[str, Any], *, role: str) -> bool:
    if role != "studio":
        return True
    explicit = (os.environ.get("RINX_PREVIEW_BREAKDOWN") or "").strip().lower()
    if explicit in {"1", "true", "yes", "on"}:
        return True
    # Studio preview is count-only — breakdown queries triple Aurora load and exceed CF proxy limits.
    return False


def run_preview(filter_doc: dict[str, Any], *, role: str = "studio") -> dict[str, Any]:
    warnings = validate_filter(filter_doc, role=role)
    prepared, adjudication_notes = prepare_filter(filter_doc)

    count_sql = _build_sql(
        prepared,
        "SELECT COUNT(DISTINCT vr.ncid) AS voter_count /*FROM*/ /*WHERE*/",
    )

    preview_timeout = int(os.environ.get("RINX_PREVIEW_STATEMENT_TIMEOUT_SEC") or "300")
    count_rows = query_sql(count_sql, statement_timeout_sec=preview_timeout)
    count = int(count_rows[0].get("voter_count") or 0) if count_rows else 0

    by_county: list[dict[str, Any]] = []
    by_precinct: list[dict[str, Any]] = []
    include_breakdown = _preview_include_breakdown(prepared, role=role)
    if count > 0 and include_breakdown:
        county_sql = _build_sql(
            prepared,
            """
SELECT TRIM(vr.county_desc) AS county_desc,
       COUNT(DISTINCT vr.ncid) AS voter_count
/*FROM*/ /*WHERE*/
GROUP BY TRIM(vr.county_desc)
ORDER BY voter_count DESC
LIMIT 25
""",
        )
        precinct_sql = _build_sql(
            prepared,
            """
SELECT TRIM(vr.county_desc) AS county_desc,
       TRIM(vr.precinct_abbrv) AS precinct_abbrv,
       TRIM(vr.precinct_desc) AS precinct_desc,
       COUNT(DISTINCT vr.ncid) AS voter_count
/*FROM*/ /*WHERE*/
GROUP BY TRIM(vr.county_desc), TRIM(vr.precinct_abbrv), TRIM(vr.precinct_desc)
ORDER BY voter_count DESC
LIMIT 25
""",
        )
        county_rows = query_sql(county_sql)
        by_county = [
            {"county": r["county_desc"], "count": int(r["voter_count"] or 0)}
            for r in county_rows
            if r.get("county_desc")
        ]
        precinct_rows = query_sql(precinct_sql)
        by_precinct = [
            {
                "county": r["county_desc"],
                "precinct": r["precinct_abbrv"],
                "precinctDesc": r.get("precinct_desc"),
                "count": int(r["voter_count"] or 0),
            }
            for r in precinct_rows
            if r.get("county_desc") and r.get("precinct_abbrv")
        ]
    elif count > 0 and role == "studio":
        warnings.append("County/precinct breakdown omitted in Studio preview (count only).")

    max_rows = _effective_max_rows(prepared, role)
    if count > max_rows:
        warnings.append(f"Pull would be capped at {max_rows} rows (matched {count})")

    return {
        "ok": True,
        "count": count,
        "maxRows": max_rows,
        "featureSet": FEATURE_SET,
        "bandSchemaVersion": BAND_SCHEMA_VERSION,
        "byCounty": by_county,
        "byPrecinct": by_precinct,
        "warnings": warnings,
        "adjudicationNotes": adjudication_notes,
    }


def build_pull_select(filter_doc: dict[str, Any], *, role: str = "studio") -> tuple[str, int]:
    validate_filter(filter_doc, role=role)
    prepared, _ = prepare_filter(filter_doc)
    output = prepared.get("output") or {}
    column_set = (output.get("columnSet") or "walk_list").strip()
    columns = COLUMN_SETS[column_set]
    max_rows = _effective_max_rows(prepared, role)

    if column_set == "brief":
        select_cols = ", ".join(f"{expr} AS {alias}" for alias, expr in columns.items())
        group_cols = "TRIM(vr.county_desc), TRIM(vr.precinct_abbrv), TRIM(vr.precinct_desc), vr.party_cd"
        order_clause = "county_desc, precinct_abbrv, party_cd"
        sql = _build_sql(
            prepared,
            f"SELECT {select_cols} /*FROM*/ /*WHERE*/ "
            f"GROUP BY {group_cols} "
            f"ORDER BY {order_clause} "
            f"LIMIT {max_rows}",
        )
        return sql, max_rows

    select_cols = ", ".join(f"{expr} AS {alias}" for alias, expr in columns.items())
    order_by = output.get("orderBy") or ["county_desc", "precinct_abbrv", "last_name"]
    order_parts = [col for col in order_by if col in columns]
    if not order_parts:
        order_parts = ["county_desc", "precinct_abbrv", "last_name"]
    order_clause = ", ".join(order_parts)

    sql = _build_sql(
        prepared,
        f"SELECT {select_cols} /*FROM*/ /*WHERE*/ "
        f"ORDER BY {order_clause} "
        f"LIMIT {max_rows}",
    )
    return sql, max_rows


def run_pull(
    filter_doc: dict[str, Any],
    *,
    requested_by: str,
    role: str = "studio",
    label: str | None = None,
    definition_id: str | None = None,
) -> dict[str, Any]:
    import csv
    import io
    import os
    import uuid
    from datetime import datetime, timedelta, timezone

    import boto3

    from staff_ops import complete_segment_export, insert_segment_export

    sql, max_rows = build_pull_select(filter_doc, role=role)
    rows = query_sql(sql)
    row_count = len(rows)

    export_id = str(uuid.uuid4())
    bucket = (os.environ.get("RINX_STAFF_EXPORTS_BUCKET") or "rinx-s3-nc-vote-data-bucket-1").strip()
    key = f"staff-exports/{export_id}.csv"
    column_set = (filter_doc.get("output") or {}).get("columnSet") or "walk_list"
    fieldnames = list(COLUMN_SETS.get(column_set, WALK_LIST_COLUMNS).keys())

    stored_filter = dict(filter_doc)
    if label:
        stored_filter["pullLabel"] = label

    insert_segment_export(
        export_id=export_id,
        filter_json=stored_filter,
        requested_by=requested_by,
        max_rows=max_rows,
        column_set=column_set,
        preview_count=None,
        status="running",
        definition_id=definition_id,
    )

    try:
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k) for k in fieldnames})
        body = buf.getvalue().encode("utf-8")

        region = os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", "us-east-1"))
        boto3.client("s3", region_name=region).put_object(
            Bucket=bucket,
            Key=key,
            Body=body,
            ContentType="text/csv",
        )

        expires = datetime.now(timezone.utc) + timedelta(days=90)
        complete_segment_export(
            export_id=export_id,
            status="ready",
            row_count=row_count,
            s3_bucket=bucket,
            s3_key=key,
            expires_at=expires.isoformat(),
            error_message=None,
        )
    except Exception as exc:
        complete_segment_export(
            export_id=export_id,
            status="failed",
            row_count=row_count,
            s3_bucket=None,
            s3_key=None,
            expires_at=None,
            error_message=str(exc),
        )
        raise

    return {
        "ok": True,
        "exportId": export_id,
        "status": "ready",
        "rowCount": row_count,
        "maxRows": max_rows,
        "featureSet": FEATURE_SET,
        "bandSchemaVersion": BAND_SCHEMA_VERSION,
        "s3Bucket": bucket,
        "s3Key": key,
        "label": label,
    }