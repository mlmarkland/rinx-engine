"""Load VTD-level voter feature rows from Aurora (PR-11 + PR-12 history features)."""
from __future__ import annotations

import os
import re
from typing import Any

import boto3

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

DEFAULT_CLUSTER_ARN = "arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1"
DEFAULT_SECRET_ARN = (
    "arn:aws:secretsmanager:us-east-1:100002491542:secret:"
    "rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016"
)
DEFAULT_REGION = "us-east-1"
DEFAULT_SOURCE_STATE = "NC"

CD_RE = re.compile(r"^([A-Z]{2})-(\d{2})$")


def _quoted_list(items: tuple[str, ...] | list[str]) -> str:
    return ", ".join("'" + s.replace("'", "''") + "'" for s in items)


def build_feature_sql(district_literals: str) -> str:
    n_primaries = len(MODELED_PRIMARIES)
    n_trump = len(TRUMP_GENERALS)
    n_other = len(OTHER_GENERALS)
    n_all_generals = len(ALL_GENERALS)
    primaries = _quoted_list(MODELED_PRIMARIES)
    trump = _quoted_list(TRUMP_GENERALS)
    other = _quoted_list(OTHER_GENERALS)
    all_generals = _quoted_list(ALL_GENERALS)

    return f"""
WITH district_filter AS (
  SELECT unnest(ARRAY[{district_literals}]) AS cd_num
),
active AS (
  SELECT
    LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') AS cd_num,
    COALESCE(NULLIF(TRIM(vr.vtd_abbrv), ''), 'UNK') AS vtd_abbrv,
    vr.party_cd,
    vr.ncid,
    CASE vr.party_cd
      WHEN 'REP' THEN {REP_REG_REP}
      WHEN 'UNA' THEN {REP_REG_UNA}
      WHEN 'DEM' THEN {REP_REG_DEM}
      ELSE {REP_REG_OTHER}
    END::float AS rep_reg_weight
  FROM voter_registration vr
  WHERE vr.status_cd = 'A'
    AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') IN (SELECT cd_num FROM district_filter)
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
voter_scored AS (
  SELECT
    a.cd_num,
    a.vtd_abbrv,
    a.party_cd,
    a.rep_reg_weight,
    COALESCE(p.primary_count, 0) / {n_primaries}::float AS primary_propensity_raw,
    p.gop_primary_loyalty,
    COALESCE(p.dem_ballot_votes, 0) / NULLIF(COALESCE(p.primary_count, 0), 0) AS cross_primary_penalty,
    CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.trump_count, 0) / {n_trump}::float END AS trump_general_loyalty,
    CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.other_count, 0) / {n_other}::float END AS gop_general_loyalty,
    CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.general_count, 0) / {n_all_generals}::float END AS general_propensity_rep,
    LEAST(
      1.0,
      COALESCE(p.primary_count, 0) / {n_primaries}::float
      + CASE
          WHEN a.party_cd = 'REP' THEN GREATEST(
            0.0,
            (COALESCE(g.general_count, 0) / {n_all_generals}::float - {GENERAL_UPLIFT_THRESHOLD})
            * {GENERAL_UPLIFT_SCALE}
          )
          ELSE 0.0
        END
    ) AS effective_propensity,
    GREATEST(
      0.0,
      ({LOYALTY_W_PRIMARY} * COALESCE(p.gop_primary_loyalty, 0))
      + ({LOYALTY_W_TRUMP} * CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.trump_count, 0) / {n_trump}::float ELSE 0 END)
      + ({LOYALTY_W_GENERAL} * CASE WHEN a.party_cd = 'REP' THEN COALESCE(g.other_count, 0) / {n_other}::float ELSE 0 END)
      - LEAST(
          {CROSS_PRIMARY_PENALTY_CAP},
          COALESCE(p.dem_ballot_votes, 0) / NULLIF(COALESCE(p.primary_count, 0), 0)
        )
    ) AS gop_loyalty_composite,
    CASE
      WHEN a.party_cd = 'REP' THEN GREATEST(
        0.0,
        (COALESCE(g.general_count, 0) / {n_all_generals}::float - {GENERAL_UPLIFT_THRESHOLD}) * {GENERAL_UPLIFT_SCALE}
      )
      ELSE 0.0
    END AS general_uplift_rep
  FROM active a
  LEFT JOIN primary_by_voter p ON p.ncid = a.ncid
  LEFT JOIN general_by_voter g ON g.ncid = a.ncid
)
SELECT
  cd_num,
  vtd_abbrv,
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
GROUP BY cd_num, vtd_abbrv
HAVING COUNT(*) >= 30
ORDER BY cd_num, vtd_abbrv
"""


def parse_cd_id(cd_id: str) -> tuple[str, str]:
    match = CD_RE.match(cd_id or "")
    if not match:
        raise ValueError(f"Invalid cdId: {cd_id}")
    return match.group(1), match.group(2)


def aurora_config() -> dict[str, str]:
    return {
        "cluster_arn": os.environ.get("RINX_DB_CLUSTER_ARN", DEFAULT_CLUSTER_ARN),
        "secret_arn": os.environ.get("RINX_DB_SECRET_ARN", DEFAULT_SECRET_ARN),
        "database": os.environ.get("RINX_DB_NAME", "postgres"),
        "region": os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", DEFAULT_REGION)),
        "source_state": os.environ.get("RINX_SOURCE_STATE", DEFAULT_SOURCE_STATE).upper(),
    }


def _rds_client(region: str):
    return boto3.client("rds-data", region_name=region)


def _field_value(field: dict[str, Any]) -> Any:
    if not field:
        return None
    if field.get("isNull"):
        return None
    for key in ("stringValue", "longValue", "doubleValue", "booleanValue"):
        if key in field:
            return field[key]
    return None


def _execute_sql(sql: str) -> list[list[Any]]:
    cfg = aurora_config()
    client = _rds_client(cfg["region"])
    response = client.execute_statement(
        resourceArn=cfg["cluster_arn"],
        secretArn=cfg["secret_arn"],
        database=cfg["database"],
        sql=sql,
        includeResultMetadata=True,
    )
    return response.get("records") or []


def load_features_for_districts(
    districts: list[str],
    geography: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Load precinct-level feature rows for ARM (PR-21a)."""
    from precinct_features import load_precinct_features_for_districts

    return load_precinct_features_for_districts(districts, geography=geography)


def _load_state_district_rows(state: str, cd_nums: list[str]) -> list[dict[str, Any]]:
    if not cd_nums:
        return []

    district_literals = ", ".join(f"'{num}'" for num in cd_nums)
    sql = build_feature_sql(district_literals)
    records = _execute_sql(sql)

    out: list[dict[str, Any]] = []
    for record in records:
        values = [_field_value(cell) for cell in record]
        if len(values) < 16:
            continue
        (
            cd_num,
            vtd_abbrv,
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
        out.append({
            "segmentId": f"{cd_id}-{vtd_abbrv}",
            "cdId": cd_id,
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
        })
    return out