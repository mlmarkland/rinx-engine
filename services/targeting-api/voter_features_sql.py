"""PR-12 / PR-20c: Shared voter-level feature SQL (voter_scored CTE)."""
from __future__ import annotations

from typing import Any

from nc_history_config import (
    ALL_GENERALS,
    CROSS_PRIMARY_PENALTY_CAP,
    GENERAL_UPLIFT_SCALE,
    GENERAL_UPLIFT_THRESHOLD,
    LOYALTY_W_GENERAL,
    LOYALTY_W_PRIMARY,
    LOYALTY_W_TRUMP,
    MODELED_PRIMARIES,
    OTHER_GENERALS,
    REP_REG_DEM,
    REP_REG_OTHER,
    REP_REG_REP,
    REP_REG_UNA,
    TRUMP_GENERALS,
)
from state_registry import TRUMP_2024_GENERAL

N_PRIMARIES = len(MODELED_PRIMARIES)
N_TRUMP = len(TRUMP_GENERALS)
N_OTHER = len(OTHER_GENERALS)
N_ALL_GENERALS = len(ALL_GENERALS)

OPS_SQL = {
    "gte": ">=",
    "gt": ">",
    "lte": "<=",
    "lt": "<",
    "eq": "=",
}


def _quoted_list(items: tuple[str, ...] | list[str]) -> str:
    return ", ".join("'" + s.replace("'", "''") + "'" for s in items)


def _sql_literal(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


# Voter-level fields exposed in PR-20c filter DSL (alias: vs).
FEATURE_FIELDS: dict[str, str] = {
    "primaryPropensityRaw": "vs.primary_propensity_raw",
    "effectivePropensity": "vs.effective_propensity",
    "gopLoyaltyComposite": "vs.gop_loyalty_composite",
    "gopPrimaryLoyalty": "vs.gop_primary_loyalty",
    "trumpGeneralLoyalty": "COALESCE(vs.trump_general_loyalty, 0)",
    "gopGeneralLoyalty": "COALESCE(vs.gop_general_loyalty, 0)",
    "crossPrimaryPenalty": "COALESCE(vs.cross_primary_penalty, 0)",
    "generalUpliftRep": "COALESCE(vs.general_uplift_rep, 0)",
    "trump2024BallotRepShare": "COALESCE(vs.trump2024_ballot_rep_share, 0)",
    "trump2020BallotRepShare": "COALESCE(vs.trump2020_ballot_rep_share, 0)",
    "trump2016BallotRepShare": "COALESCE(vs.trump2016_ballot_rep_share, 0)",
    "primaryFighter": (
        f"CASE WHEN vs.primary_propensity_raw >= {4 / N_PRIMARIES:.6f} THEN 1 ELSE 0 END"
    ),
}

FEATURE_FIELD_META: list[dict[str, Any]] = [
    {
        "field": "primaryPropensityRaw",
        "label": "Primary propensity (raw)",
        "type": "float",
        "range": [0, 1],
        "note": "Modeled GOP primaries participated / 6",
    },
    {
        "field": "primaryFighter",
        "label": "Primary fighter",
        "type": "boolean",
        "preset": {"op": "eq", "value": 1},
        "note": "≥ 4 of 6 modeled GOP primaries",
    },
    {
        "field": "gopLoyaltyComposite",
        "label": "GOP loyalty composite",
        "type": "float",
        "range": [0, 1],
    },
    {
        "field": "trumpGeneralLoyalty",
        "label": "Trump-cycle general loyalty (REP)",
        "type": "float",
        "range": [0, 1],
    },
    {
        "field": "trump2024BallotRepShare",
        "label": "2024 Trump general REP ballot",
        "type": "float",
        "range": [0, 1],
        "note": "1.0 if voted REP in 11/05/2024 GENERAL; else 0",
    },
    {
        "field": "effectivePropensity",
        "label": "Effective propensity",
        "type": "float",
        "range": [0, 1],
    },
]


def build_voter_scored_ctes(*, active_cte_sql: str) -> str:
    """Return SQL CTEs: active, primary_by_voter, general_by_voter, ballot_by_voter, voter_scored."""
    primaries = _quoted_list(MODELED_PRIMARIES)
    trump = _quoted_list(TRUMP_GENERALS)
    other = _quoted_list(OTHER_GENERALS)
    all_generals = _quoted_list(ALL_GENERALS)

    return f"""
active AS (
{active_cte_sql}
),
primary_by_voter AS (
  SELECT
    a.ncid,
    COUNT(DISTINCT vh.election_desc)::float AS primary_count,
    AVG(
      CASE NULLIF(TRIM(vh.voted_party_cd), '')
        WHEN 'REP' THEN 1.0
        WHEN 'DEM' THEN 0.0
        ELSE 0.5
      END
    ) AS gop_primary_loyalty,
    COUNT(*) FILTER (
      WHERE NULLIF(TRIM(vh.voted_party_cd), '') = 'DEM'
        AND a.party_cd IN ('REP', 'UNA')
    )::float AS dem_ballot_votes
  FROM active a
  JOIN voter_history vh ON vh.ncid = a.ncid
    AND vh.election_desc IN ({primaries})
  GROUP BY a.ncid
),
general_by_voter AS (
  SELECT
    a.ncid,
    COUNT(DISTINCT vh.election_desc) FILTER (
      WHERE vh.election_desc IN ({trump})
    )::float AS trump_count,
    COUNT(DISTINCT vh.election_desc) FILTER (
      WHERE vh.election_desc IN ({other})
    )::float AS other_count,
    COUNT(DISTINCT vh.election_desc)::float AS general_count
  FROM active a
  JOIN voter_history vh ON vh.ncid = a.ncid
    AND vh.election_desc IN ({all_generals})
  GROUP BY a.ncid
),
ballot_by_voter AS (
  SELECT
    a.ncid,
    MAX(CASE WHEN vh.election_desc = '11/08/2016 GENERAL'
      THEN CASE WHEN NULLIF(TRIM(vh.voted_party_cd), '') = 'REP' THEN 1.0 ELSE 0.0 END
    END) AS trump2016_ballot_rep_share,
    MAX(CASE WHEN vh.election_desc = '11/03/2020 GENERAL'
      THEN CASE WHEN NULLIF(TRIM(vh.voted_party_cd), '') = 'REP' THEN 1.0 ELSE 0.0 END
    END) AS trump2020_ballot_rep_share,
    MAX(CASE WHEN vh.election_desc = {_sql_literal(TRUMP_2024_GENERAL)}
      THEN CASE WHEN NULLIF(TRIM(vh.voted_party_cd), '') = 'REP' THEN 1.0 ELSE 0.0 END
    END) AS trump2024_ballot_rep_share
  FROM active a
  LEFT JOIN voter_history vh ON vh.ncid = a.ncid
    AND vh.election_desc IN ('11/08/2016 GENERAL', '11/03/2020 GENERAL', {_sql_literal(TRUMP_2024_GENERAL)})
  GROUP BY a.ncid
),
voter_scored AS (
  SELECT
    a.ncid,
    a.cd_num,
    a.county_desc,
    a.precinct_abbrv,
    a.precinct_desc,
    a.vtd_abbrv,
    a.party_cd,
    a.rep_reg_weight,
    COALESCE(p.primary_count, 0) / {N_PRIMARIES}::float AS primary_propensity_raw,
    p.gop_primary_loyalty,
    COALESCE(p.dem_ballot_votes, 0) / NULLIF(COALESCE(p.primary_count, 0), 0) AS cross_primary_penalty,
    CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.trump_count, 0) / {N_TRUMP}::float END AS trump_general_loyalty,
    CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.other_count, 0) / {N_OTHER}::float END AS gop_general_loyalty,
    CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.general_count, 0) / {N_ALL_GENERALS}::float END AS general_propensity_rep,
    LEAST(
      1.0,
      COALESCE(p.primary_count, 0) / {N_PRIMARIES}::float
      + CASE
          WHEN a.party_cd = 'REP' THEN GREATEST(
            0.0,
            (COALESCE(g.general_count, 0) / {N_ALL_GENERALS}::float - {GENERAL_UPLIFT_THRESHOLD})
            * {GENERAL_UPLIFT_SCALE}
          )
          ELSE 0.0
        END
    ) AS effective_propensity,
    GREATEST(
      0.0,
      ({LOYALTY_W_PRIMARY} * COALESCE(p.gop_primary_loyalty, 0))
      + ({LOYALTY_W_TRUMP} * CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.trump_count, 0) / {N_TRUMP}::float ELSE 0 END)
      + ({LOYALTY_W_GENERAL} * CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.other_count, 0) / {N_OTHER}::float ELSE 0 END)
      - LEAST(
          {CROSS_PRIMARY_PENALTY_CAP},
          COALESCE(p.dem_ballot_votes, 0) / NULLIF(COALESCE(p.primary_count, 0), 0)
        )
    ) AS gop_loyalty_composite,
    CASE
      WHEN a.party_cd = 'REP' THEN GREATEST(
        0.0,
        (COALESCE(g.general_count, 0) / {N_ALL_GENERALS}::float - {GENERAL_UPLIFT_THRESHOLD}) * {GENERAL_UPLIFT_SCALE}
      )
      ELSE 0.0
    END AS general_uplift_rep,
    b.trump2016_ballot_rep_share,
    b.trump2020_ballot_rep_share,
    b.trump2024_ballot_rep_share
  FROM active a
  LEFT JOIN primary_by_voter p ON p.ncid = a.ncid
  LEFT JOIN general_by_voter g ON g.ncid = a.ncid
  LEFT JOIN ballot_by_voter b ON b.ncid = a.ncid
)"""


def build_active_select_for_segment(where_clause: str) -> str:
    return f"""
  SELECT
    vr.ncid,
    LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') AS cd_num,
    TRIM(vr.county_desc) AS county_desc,
    COALESCE(NULLIF(TRIM(vr.precinct_abbrv), ''), 'UNK') AS precinct_abbrv,
    TRIM(vr.precinct_desc) AS precinct_desc,
    COALESCE(NULLIF(TRIM(vr.vtd_abbrv), ''), 'UNK') AS vtd_abbrv,
    vr.party_cd,
    CASE vr.party_cd
      WHEN 'REP' THEN {REP_REG_REP}
      WHEN 'UNA' THEN {REP_REG_UNA}
      WHEN 'DEM' THEN {REP_REG_DEM}
      ELSE {REP_REG_OTHER}
    END::float AS rep_reg_weight
  FROM voter_registration vr
  WHERE {where_clause}"""


def feature_predicate_sql(rule: dict[str, Any]) -> str:
    field = str(rule.get("field") or "").strip()
    op = str(rule.get("op") or "gte").strip().lower()
    if field not in FEATURE_FIELDS:
        raise ValueError(f"Unknown feature field: {field}")
    if op not in OPS_SQL:
        raise ValueError(f"Unknown feature op: {op}")
    expr = FEATURE_FIELDS[field]
    value = rule.get("value")
    if value is None:
        raise ValueError(f"feature rule for {field} missing value")
    if field == "primaryFighter" and op == "eq" and int(value) == 1:
        return f"vs.primary_propensity_raw >= {4 / N_PRIMARIES:.6f}"
    sql_op = OPS_SQL[op]
    if isinstance(value, bool):
        num = "1" if value else "0"
    elif isinstance(value, int):
        num = str(value)
    else:
        num = str(float(value))
    return f"({expr}) {sql_op} {num}"


SIMPLE_FEATURE_FIELDS = frozenset(
    {"primaryPropensityRaw", "primaryFighter", "trump2024BallotRepShare", "trump2020BallotRepShare", "trump2016BallotRepShare"}
)


def uses_full_feature_cte(features: dict[str, Any] | None) -> bool:
    if not features:
        return False
    for bucket in ("all", "any", "none"):
        for rule in features.get(bucket) or []:
            field = str(rule.get("field") or "").strip()
            if field and field not in SIMPLE_FEATURE_FIELDS:
                return True
    return False


def _min_primaries_for_raw(value: float) -> int:
    import math

    return max(0, math.ceil(float(value) * N_PRIMARIES - 1e-9))


def _simple_rule_cte(rule: dict[str, Any], *, idx: int, source_alias: str = "filtered") -> tuple[str, str]:
    field = str(rule.get("field") or "").strip()
    op = str(rule.get("op") or "gte").strip().lower()
    if op not in OPS_SQL:
        raise ValueError(f"Unknown feature op: {op}")
    value = rule.get("value")
    if value is None:
        raise ValueError(f"feature rule for {field} missing value")

    alias = f"feat_{idx}"
    primaries = _quoted_list(MODELED_PRIMARIES)

    if field == "primaryFighter" and op == "eq" and int(value) == 1:
        min_p = 4
    elif field == "primaryPropensityRaw":
        if op not in {"gte", "gt"}:
            raise ValueError(f"primaryPropensityRaw op {op} not supported in simple path")
        min_p = _min_primaries_for_raw(float(value))
        if op == "gt" and float(value) * N_PRIMARIES == min_p:
            min_p += 1
    elif field in {
        "trump2024BallotRepShare",
        "trump2020BallotRepShare",
        "trump2016BallotRepShare",
    }:
        election = {
            "trump2024BallotRepShare": TRUMP_2024_GENERAL,
            "trump2020BallotRepShare": "11/03/2020 GENERAL",
            "trump2016BallotRepShare": "11/08/2016 GENERAL",
        }[field]
        desc = _sql_literal(election)
        if float(value) > 0:
            cte = f"""
{alias} AS (
  SELECT DISTINCT vh.ncid
  FROM voter_history vh
  INNER JOIN {source_alias} f ON f.ncid = vh.ncid
  WHERE vh.election_desc = {desc}
    AND NULLIF(TRIM(vh.voted_party_cd), '') = 'REP'
)"""
        else:
            cte = f"""
{alias} AS (
  SELECT DISTINCT vh.ncid
  FROM voter_history vh
  INNER JOIN {source_alias} f ON f.ncid = vh.ncid
  WHERE vh.election_desc = {desc}
)"""
        return cte, f"INNER JOIN {alias} ON {alias}.ncid = vr.ncid"
    else:
        raise ValueError(f"Field {field} requires full feature CTE")

    cte = f"""
{alias} AS (
  SELECT vh.ncid
  FROM voter_history vh
  INNER JOIN {source_alias} f ON f.ncid = vh.ncid
  WHERE vh.election_desc IN ({primaries})
  GROUP BY vh.ncid
  HAVING COUNT(DISTINCT vh.election_desc) >= {int(min_p)}
)"""
    return cte, f"INNER JOIN {alias} ON {alias}.ncid = vr.ncid"


def build_filtered_feature_prefix(
    reg_where_sql: str,
    features: dict[str, Any],
    *,
    election_ctes: list[str] | None = None,
    election_source_alias: str = "filtered",
) -> tuple[str, str]:
    """Return (WITH prefix, join clause chaining election + feature CTEs onto filtered vr)."""
    ctes = [
        f"""
filtered AS (
  SELECT vr.*
  FROM voter_registration vr
  WHERE {reg_where_sql}
)"""
    ]
    if election_ctes:
        ctes.extend(election_ctes)

    joins: list[str] = []
    source_alias = election_source_alias
    idx = 0
    for bucket in ("all", "any"):
        for rule in features.get(bucket) or []:
            cte, join = _simple_rule_cte(rule, idx=idx, source_alias=source_alias)
            ctes.append(cte)
            joins.append(join)
            idx += 1
    if election_ctes and election_source_alias != "filtered":
        joins.insert(0, f"INNER JOIN {election_source_alias} ON {election_source_alias}.ncid = vr.ncid")
    if features.get("none"):
        raise ValueError("features.none not supported in simple path yet")
    prefix = "WITH " + ",\n".join(ctes)
    return prefix, " ".join(joins)


def build_active_select_from_filtered(*, scope_join: str = "") -> str:
    return f"""
  SELECT
    vr.ncid,
    LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') AS cd_num,
    TRIM(vr.county_desc) AS county_desc,
    COALESCE(NULLIF(TRIM(vr.precinct_abbrv), ''), 'UNK') AS precinct_abbrv,
    TRIM(vr.precinct_desc) AS precinct_desc,
    COALESCE(NULLIF(TRIM(vr.vtd_abbrv), ''), 'UNK') AS vtd_abbrv,
    vr.party_cd,
    CASE vr.party_cd
      WHEN 'REP' THEN {REP_REG_REP}
      WHEN 'UNA' THEN {REP_REG_UNA}
      WHEN 'DEM' THEN {REP_REG_DEM}
      ELSE {REP_REG_OTHER}
    END::float AS rep_reg_weight
  FROM filtered vr {scope_join}"""


def build_feature_where_clauses(features: dict[str, Any] | None) -> list[str]:
    if not features:
        return []
    clauses: list[str] = []
    for bucket, combiner in (("all", "AND"), ("any", "OR")):
        rules = features.get(bucket) or []
        if not rules:
            continue
        parts = [feature_predicate_sql(rule) for rule in rules]
        if len(parts) == 1:
            clauses.append(parts[0])
        else:
            clauses.append("(" + f" {combiner} ".join(parts) + ")")
    for rule in features.get("none") or []:
        clauses.append(f"NOT ({feature_predicate_sql(rule)})")
    return clauses