"""Analyze NC precinct_abbrv vs vtd_abbrv granularity in Aurora voter_registration."""
from __future__ import annotations

import os
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..", "services", "targeting-api")
sys.path.insert(0, ROOT)

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")

from staff_ops import query_sql  # noqa: E402


def main() -> None:
    cd = "03"

    print("=== NC-03 active voters: unit counts ===")
    summary = query_sql(
        f"""
        SELECT
          COUNT(DISTINCT vr.ncid) AS active_voters,
          COUNT(DISTINCT TRIM(vr.county_desc)) AS counties,
          COUNT(DISTINCT TRIM(vr.vtd_abbrv)) AS vtd_abbrv_distinct,
          COUNT(DISTINCT TRIM(vr.precinct_abbrv)) AS precinct_abbrv_distinct,
          COUNT(DISTINCT (TRIM(vr.county_desc), TRIM(vr.vtd_abbrv))) AS county_vtd_pairs,
          COUNT(DISTINCT (TRIM(vr.county_desc), TRIM(vr.precinct_abbrv))) AS county_precinct_pairs
        FROM voter_registration vr
        WHERE vr.status_cd = 'A'
          AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '{cd}'
        """
    )[0]
    for k, v in summary.items():
        print(f"  {k}: {v}")

    print("\n=== VTD size distribution (county+VTD, NC-03) ===")
    vtd_rows = query_sql(
        f"""
        SELECT
          TRIM(vr.county_desc) AS county_desc,
          TRIM(vr.vtd_abbrv) AS vtd_abbrv,
          COUNT(DISTINCT vr.ncid) AS voter_count
        FROM voter_registration vr
        WHERE vr.status_cd = 'A'
          AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '{cd}'
          AND NULLIF(TRIM(vr.vtd_abbrv), '') IS NOT NULL
        GROUP BY 1, 2
        ORDER BY voter_count DESC
        LIMIT 15
        """
    )
    vtd_stats = query_sql(
        f"""
        WITH units AS (
          SELECT COUNT(DISTINCT vr.ncid) AS voter_count
          FROM voter_registration vr
          WHERE vr.status_cd = 'A'
            AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '{cd}'
            AND NULLIF(TRIM(vr.vtd_abbrv), '') IS NOT NULL
          GROUP BY TRIM(vr.county_desc), TRIM(vr.vtd_abbrv)
        )
        SELECT
          COUNT(*) AS unit_count,
          MIN(voter_count) AS min_voters,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY voter_count) AS median_voters,
          AVG(voter_count)::bigint AS avg_voters,
          MAX(voter_count) AS max_voters
        FROM units
        """
    )[0]
    print("  stats:", vtd_stats)
    for r in vtd_rows[:8]:
        print(f"  {r['county_desc']}/{r['vtd_abbrv']}: {r['voter_count']}")

    print("\n=== Precinct size distribution (county+precinct, NC-03) ===")
    pct_rows = query_sql(
        f"""
        SELECT
          TRIM(vr.county_desc) AS county_desc,
          TRIM(vr.precinct_abbrv) AS precinct_abbrv,
          COUNT(DISTINCT vr.ncid) AS voter_count
        FROM voter_registration vr
        WHERE vr.status_cd = 'A'
          AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '{cd}'
          AND NULLIF(TRIM(vr.precinct_abbrv), '') IS NOT NULL
        GROUP BY 1, 2
        ORDER BY voter_count DESC
        LIMIT 15
        """
    )
    pct_stats = query_sql(
        f"""
        WITH units AS (
          SELECT COUNT(DISTINCT vr.ncid) AS voter_count
          FROM voter_registration vr
          WHERE vr.status_cd = 'A'
            AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '{cd}'
            AND NULLIF(TRIM(vr.precinct_abbrv), '') IS NOT NULL
          GROUP BY TRIM(vr.county_desc), TRIM(vr.precinct_abbrv)
        )
        SELECT
          COUNT(*) AS unit_count,
          MIN(voter_count) AS min_voters,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY voter_count) AS median_voters,
          AVG(voter_count)::bigint AS avg_voters,
          MAX(voter_count) AS max_voters
        FROM units
        """
    )[0]
    print("  stats:", pct_stats)
    for r in pct_rows[:8]:
        print(f"  {r['county_desc']}/{r['precinct_abbrv']}: {r['voter_count']}")

    print("\n=== Precincts per county (NC-03) ===")
    per_county = query_sql(
        f"""
        SELECT
          TRIM(vr.county_desc) AS county_desc,
          COUNT(DISTINCT vr.ncid) AS county_voters,
          COUNT(DISTINCT TRIM(vr.precinct_abbrv)) AS precinct_count,
          COUNT(DISTINCT TRIM(vr.vtd_abbrv)) AS vtd_count
        FROM voter_registration vr
        WHERE vr.status_cd = 'A'
          AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '{cd}'
        GROUP BY 1
        ORDER BY county_voters DESC
        """
    )
    for r in per_county:
        pct_share = []
        if r["county_voters"] and r["precinct_count"]:
            avg_pct = 100.0 / int(r["precinct_count"])
            pct_share = f"~{avg_pct:.1f}% avg if equal split"
        print(
            f"  {r['county_desc']}: voters={r['county_voters']}, "
            f"precincts={r['precinct_count']}, vtds={r['vtd_count']} ({pct_share})"
        )

    print("\n=== VTD vs precinct relationship (NC-03, DUPLIN sample) ===")
    dup = query_sql(
        """
        SELECT
          TRIM(vr.vtd_abbrv) AS vtd_abbrv,
          COUNT(DISTINCT TRIM(vr.precinct_abbrv)) AS precincts_in_vtd,
          COUNT(DISTINCT vr.ncid) AS voters
        FROM voter_registration vr
        WHERE vr.status_cd = 'A'
          AND UPPER(TRIM(vr.county_desc)) = 'DUPLIN'
          AND LPAD(TRIM(vr.cong_dist_abbrv), 2, '0') = '03'
        GROUP BY 1
        ORDER BY voters DESC
        LIMIT 10
        """
    )
    for r in dup:
        print(f"  VTD {r['vtd_abbrv']}: {r['voters']} voters, {r['precincts_in_vtd']} precinct(s)")

    print("\n=== Precinct within VTD (DUPLIN ALBE) ===")
    albe = query_sql(
        """
        SELECT
          TRIM(vr.precinct_abbrv) AS precinct_abbrv,
          COUNT(DISTINCT vr.ncid) AS voters
        FROM voter_registration vr
        WHERE vr.status_cd = 'A'
          AND UPPER(TRIM(vr.county_desc)) = 'DUPLIN'
          AND TRIM(vr.vtd_abbrv) = 'ALBE'
        GROUP BY 1
        ORDER BY voters DESC
        """
    )
    for r in albe:
        print(f"  precinct {r['precinct_abbrv']}: {r['voters']} voters")

    print("\n=== Statewide sanity (all NC active) ===")
    statewide = query_sql(
        """
        WITH vtd AS (
          SELECT COUNT(DISTINCT vr.ncid) AS n
          FROM voter_registration vr
          WHERE vr.status_cd = 'A' AND NULLIF(TRIM(vr.vtd_abbrv), '') IS NOT NULL
          GROUP BY TRIM(vr.county_desc), TRIM(vr.vtd_abbrv)
        ),
        pct AS (
          SELECT COUNT(DISTINCT vr.ncid) AS n
          FROM voter_registration vr
          WHERE vr.status_cd = 'A' AND NULLIF(TRIM(vr.precinct_abbrv), '') IS NOT NULL
          GROUP BY TRIM(vr.county_desc), TRIM(vr.precinct_abbrv)
        )
        SELECT
          (SELECT COUNT(*) FROM vtd) AS vtd_units,
          (SELECT MIN(n) FROM vtd) AS vtd_min,
          (SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY n) FROM vtd) AS vtd_median,
          (SELECT MAX(n) FROM vtd) AS vtd_max,
          (SELECT COUNT(*) FROM pct) AS precinct_units,
          (SELECT MIN(n) FROM pct) AS pct_min,
          (SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY n) FROM pct) AS pct_median,
          (SELECT MAX(n) FROM pct) AS pct_max
        """
    )[0]
    for k, v in statewide.items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main()