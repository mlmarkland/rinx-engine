"""PR-21a: Precinct-level Aurora feature rollup for ARM clustering."""
from __future__ import annotations

from typing import Any

from arm_geo import build_vr_geo_clauses, parse_cd_id
from aurora_features import _execute_sql, _field_value, aurora_config
from state_registry import STATES
from voter_features_sql import build_active_select_for_segment, build_voter_scored_ctes


def build_precinct_feature_sql(
    district_literals: str,
    geography: dict[str, Any] | None = None,
    *,
    min_unit_voters: int = 30,
) -> str:
    geo_clauses = build_vr_geo_clauses(geography)
    where_parts = [
        "vr.status_cd = 'A'",
        "LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') IN (SELECT cd_num FROM district_filter)",
    ]
    where_parts.extend(geo_clauses)
    active_sql = build_active_select_for_segment(" AND ".join(where_parts))
    scored_ctes = build_voter_scored_ctes(active_cte_sql=active_sql)
    return f"""
WITH district_filter AS (
  SELECT unnest(ARRAY[{district_literals}]) AS cd_num
),{scored_ctes}
SELECT
  cd_num,
  county_desc,
  precinct_abbrv,
  MAX(precinct_desc) AS precinct_desc,
  COUNT(*)::int AS voter_count,
  (SUM(rep_reg_weight * effective_propensity) / NULLIF(SUM(rep_reg_weight), 0))::float AS primary_propensity,
  (SUM(rep_reg_weight * COALESCE(general_propensity_rep, 0))
    / NULLIF(SUM(rep_reg_weight) FILTER (WHERE general_propensity_rep IS NOT NULL), 0))::float AS general_turnout,
  (SUM(rep_reg_weight * gop_loyalty_composite) / NULLIF(SUM(rep_reg_weight), 0))::float AS border_score,
  (SUM(rep_reg_weight * primary_propensity_raw) / NULLIF(SUM(rep_reg_weight), 0))::float AS spending_score,
  (SUM(rep_reg_weight * (1.0 - LEAST(1.0, cross_primary_penalty)))
    / NULLIF(SUM(rep_reg_weight), 0))::float AS culture_score,
  (SUM(rep_reg_weight * (1.0 - COALESCE(gop_primary_loyalty, 0.5)))
    / NULLIF(SUM(rep_reg_weight), 0))::float AS establishment_lean,
  (SUM(rep_reg_weight * COALESCE(gop_primary_loyalty, 0)) / NULLIF(SUM(rep_reg_weight), 0))::float AS meta_gop_primary,
  (SUM(rep_reg_weight * COALESCE(trump_general_loyalty, 0))
    / NULLIF(SUM(rep_reg_weight) FILTER (WHERE trump_general_loyalty IS NOT NULL), 0))::float AS meta_trump_general,
  (SUM(rep_reg_weight * COALESCE(gop_general_loyalty, 0))
    / NULLIF(SUM(rep_reg_weight) FILTER (WHERE gop_general_loyalty IS NOT NULL), 0))::float AS meta_gop_general,
  (SUM(rep_reg_weight * cross_primary_penalty) / NULLIF(SUM(rep_reg_weight), 0))::float AS meta_cross_penalty,
  (SUM(rep_reg_weight * gop_loyalty_composite) / NULLIF(SUM(rep_reg_weight), 0))::float AS meta_gop_loyalty,
  (SUM(rep_reg_weight * primary_propensity_raw) / NULLIF(SUM(rep_reg_weight), 0))::float AS meta_primary_raw,
  (SUM(rep_reg_weight * general_uplift_rep)
    / NULLIF(SUM(rep_reg_weight) FILTER (WHERE party_cd = 'REP'), 0))::float AS meta_general_uplift
FROM voter_scored
GROUP BY cd_num, county_desc, precinct_abbrv
HAVING COUNT(*) >= {int(min_unit_voters)}
ORDER BY cd_num, county_desc, precinct_abbrv
"""


def _row_from_record(state: str, record: list[Any]) -> dict[str, Any] | None:
    values = [_field_value(cell) for cell in record]
    if len(values) < 18:
        return None
    (
        cd_num,
        county_desc,
        precinct_abbrv,
        precinct_desc,
        voter_count,
        primary_p,
        general_t,
        border,
        spending,
        culture,
        estab,
        meta_gop_pri,
        meta_trump,
        meta_gop_gen,
        meta_cross,
        meta_loyalty,
        meta_pri_raw,
        meta_uplift,
    ) = values
    cd_id = f"{state}-{str(cd_num).zfill(2)}"
    county = str(county_desc or "").strip()
    precinct = str(precinct_abbrv or "").strip()
    pdesc = str(precinct_desc or precinct or "").strip()
    return {
        "segmentId": f"{cd_id}-{county}-{precinct}",
        "cdId": cd_id,
        "countyDesc": county,
        "precinctAbbrv": precinct,
        "precinctDesc": pdesc,
        "voterCount": int(voter_count or 0),
        "primaryPropensity": float(primary_p or 0),
        "generalTurnout": float(general_t or 0),
        "borderScore": float(border or 0),
        "spendingScore": float(spending or 0),
        "cultureScore": float(culture or 0),
        "establishmentLean": float(estab or 0),
        "gopPrimaryLoyalty": float(meta_gop_pri or 0),
        "trumpGeneralLoyalty": float(meta_trump or 0),
        "gopGeneralLoyalty": float(meta_gop_gen or 0),
        "crossPrimaryPenalty": float(meta_cross or 0),
        "gopLoyaltyComposite": float(meta_loyalty or 0),
        "primaryPropensityRaw": float(meta_pri_raw or 0),
        "generalUpliftRep": float(meta_uplift or 0),
    }


def load_precinct_features_for_districts(
    districts: list[str],
    geography: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    cfg = aurora_config()
    source_state = cfg["source_state"]
    min_unit = int(STATES.get(source_state, {}).get("minUnitVoters") or 30)

    by_state: dict[str, list[str]] = {}
    for cd_id in districts:
        state, cd_num = parse_cd_id(cd_id)
        by_state.setdefault(state, []).append(cd_num)

    rows: list[dict[str, Any]] = []
    for state, cd_nums in by_state.items():
        if state != source_state:
            continue
        if not cd_nums:
            continue
        district_literals = ", ".join(f"'{num}'" for num in sorted(set(cd_nums)))
        sql = build_precinct_feature_sql(
            district_literals,
            geography,
            min_unit_voters=min_unit,
        )
        for record in _execute_sql(sql):
            row = _row_from_record(state, record)
            if row:
                rows.append(row)
    return rows