"""PR-21a-1 unit tests — ARM geography validation and SQL clauses (no Aurora)."""
from __future__ import annotations

import unittest

from arm_geo import (
    build_vr_geo_clauses,
    normalize_arm_geography,
    validate_arm_geography,
)
from cluster import (
    apply_relative_hit_overlay,
    build_segment_geography,
    compute_adaptive_floor,
    resolve_min_primary,
)
from precinct_features import build_precinct_feature_sql


def _synthetic_row(prop: float, voters: int = 500) -> dict:
    return {
        "cdId": "NC-03",
        "primaryPropensity": prop,
        "generalTurnout": 0.6,
        "borderScore": 0.5,
        "spendingScore": 0.3,
        "cultureScore": 0.4,
        "establishmentLean": 0.3,
        "voterCount": voters,
        "gopPrimaryLoyalty": 0.5,
    }


NC_COUNTIES_BY_CD = {
    "03": ["GREENE", "DUPLIN", "LENOIR"],
    "11": ["BUNCOMBE", "MADISON", "YANCEY"],
}


class TestNormalizeArmGeography(unittest.TestCase):
    def test_uppercases_counties(self) -> None:
        geo = normalize_arm_geography({"counties": ["greene", "Sampson"]})
        self.assertEqual(geo["counties"], ["GREENE", "SAMPSON"])

    def test_precinct_objects(self) -> None:
        geo = normalize_arm_geography(
            {"precincts": [{"county": "duplin", "precinct": "ALBE"}]}
        )
        self.assertEqual(geo["precincts"], [{"county": "DUPLIN", "precinct": "ALBE"}])


class TestBuildVrGeoClauses(unittest.TestCase):
    def test_county_clause(self) -> None:
        clauses = build_vr_geo_clauses({"counties": ["GREENE"]})
        self.assertEqual(len(clauses), 1)
        self.assertIn("GREENE", clauses[0])
        self.assertIn("county_desc", clauses[0])

    def test_precinct_pair_clause(self) -> None:
        clauses = build_vr_geo_clauses(
            {"precincts": [{"county": "DUPLIN", "precinct": "ALBE"}]}
        )
        self.assertEqual(len(clauses), 1)
        self.assertIn("DUPLIN", clauses[0])
        self.assertIn("ALBE", clauses[0])


class TestValidateArmGeography(unittest.TestCase):
    def test_empty_geo_ok(self) -> None:
        geo = validate_arm_geography(None, ["NC-03", "NC-11"], counties_by_cd=NC_COUNTIES_BY_CD)
        self.assertEqual(geo["counties"], [])

    def test_q2_requires_each_cd_covered(self) -> None:
        with self.assertRaises(ValueError) as ctx:
            validate_arm_geography(
                {"counties": ["GREENE"]},
                ["NC-03", "NC-11"],
                counties_by_cd=NC_COUNTIES_BY_CD,
            )
        self.assertIn("NC-11", str(ctx.exception))

    def test_valid_multi_cd_geo(self) -> None:
        geo = validate_arm_geography(
            {"counties": ["GREENE", "BUNCOMBE"]},
            ["NC-03", "NC-11"],
            counties_by_cd=NC_COUNTIES_BY_CD,
        )
        self.assertEqual(geo["counties"], ["GREENE", "BUNCOMBE"])

    def test_unknown_county_rejected(self) -> None:
        with self.assertRaises(ValueError):
            validate_arm_geography(
                {"counties": ["WAKE"]},
                ["NC-03"],
                counties_by_cd=NC_COUNTIES_BY_CD,
            )


class TestPrecinctFeatureSql(unittest.TestCase):
    def test_sql_uses_precinct_group_by(self) -> None:
        sql = build_precinct_feature_sql("'03'", {"counties": ["GREENE"]})
        self.assertIn("GROUP BY cd_num, county_desc, precinct_abbrv", sql)
        self.assertIn("voter_scored", sql)
        self.assertIn("GREENE", sql)

    def test_sql_includes_district_filter(self) -> None:
        sql = build_precinct_feature_sql("'03','11'")
        self.assertIn("district_filter", sql)
        self.assertIn("HAVING COUNT(*) >= 30", sql)


class TestAdaptiveFloor(unittest.TestCase):
    def test_sparse_cd_floor_below_global_cap(self) -> None:
        rows = [
            _synthetic_row(0.12, 400),
            _synthetic_row(0.15, 450),
            _synthetic_row(0.18, 500),
            _synthetic_row(0.22, 520),
            _synthetic_row(0.28, 600),
            _synthetic_row(0.31, 700),
        ]
        floor = compute_adaptive_floor(rows, k=4)
        self.assertLess(floor, 0.35)
        self.assertGreaterEqual(floor, 0.12)

    def test_explicit_override_skips_adaptive(self) -> None:
        rows = [_synthetic_row(0.2)]
        self.assertEqual(resolve_min_primary(rows, 4, 0.35), 0.35)

    def test_adaptive_when_override_none(self) -> None:
        rows = [_synthetic_row(0.16, 500), _synthetic_row(0.20, 500)]
        floor = resolve_min_primary(rows, 4, None)
        self.assertLessEqual(floor, 0.35)


class TestBuildSegmentGeography(unittest.TestCase):
    def test_county_shares_and_top_precincts(self) -> None:
        members = [
            {
                "countyDesc": "GREENE",
                "precinctAbbrv": "ARBA",
                "precinctDesc": "Arba",
                "voterCount": 400,
                "primaryPropensityRaw": 0.225,
            },
            {
                "countyDesc": "GREENE",
                "precinctAbbrv": "SNOW",
                "precinctDesc": "Snow Hill",
                "voterCount": 200,
                "primaryPropensityRaw": 0.18,
            },
            {
                "countyDesc": "DUPLIN",
                "precinctAbbrv": "ALBE",
                "precinctDesc": "Albertson",
                "voterCount": 300,
                "primaryPropensityRaw": 0.31,
            },
        ]
        geo = build_segment_geography(members)
        self.assertEqual(len(geo["counties"]), 2)
        self.assertEqual(geo["counties"][0]["county"], "GREENE")
        self.assertAlmostEqual(geo["counties"][0]["voterShare"], 600 / 900, places=4)
        self.assertEqual(geo["counties"][0]["precinctCount"], 2)
        self.assertEqual(len(geo["topPrecincts"]), 3)
        self.assertEqual(geo["topPrecincts"][0]["county"], "GREENE")
        self.assertEqual(geo["topPrecincts"][0]["precinct"], "ARBA")
        self.assertEqual(geo["topPrecincts"][0]["primaryFighterPct"], 22.5)

    def test_empty_members(self) -> None:
        geo = build_segment_geography([])
        self.assertEqual(geo, {"counties": [], "topPrecincts": []})


class TestRelativeHitOverlay(unittest.TestCase):
    def test_relative_when_few_absolute_hot(self) -> None:
        segments = [
            {"priorityScore": 0.40, "hitRating": "COLD"},
            {"priorityScore": 0.50, "hitRating": "COLD"},
            {"priorityScore": 0.60, "hitRating": "COLD"},
            {"priorityScore": 0.70, "hitRating": "COLD"},
        ]
        mode = apply_relative_hit_overlay(segments)
        self.assertEqual(mode, "relative")
        self.assertEqual(segments[-1]["hitRating"], "HOT")
        self.assertEqual(segments[0]["hitRating"], "COLD")

    def test_absolute_when_two_hot(self) -> None:
        segments = [
            {"priorityScore": 0.90, "hitRating": "HOT"},
            {"priorityScore": 0.88, "hitRating": "HOT"},
            {"priorityScore": 0.50, "hitRating": "COLD"},
        ]
        mode = apply_relative_hit_overlay(segments)
        self.assertEqual(mode, "absolute")
        self.assertEqual(segments[0]["hitRating"], "HOT")


if __name__ == "__main__":
    unittest.main()