"""PR-20c unit tests — segment filter DSL and SQL generation (no Aurora)."""
from __future__ import annotations

import unittest

from feature_adjudication import adjudicate_features, prepare_filter
from staff_ops import _apply_sql_timeout
from segment_engine import (
    _build_election_cte_chain,
    _build_sql,
    build_pull_select,
    validate_filter,
    _normalize_precincts,
    _registration_where_sql,
    _uses_features,
)
from state_registry import BAND_SCHEMA_VERSION, FEATURE_SET, FILTER_VERSION
from voter_features_sql import build_feature_where_clauses, feature_predicate_sql


class TestPrecinctGeo(unittest.TestCase):
    def test_v2_precinct_objects(self) -> None:
        pairs = _normalize_precincts(
            {
                "counties": ["DUPLIN"],
                "precincts": [{"county": "DUPLIN", "precinct": "ALBE"}],
            }
        )
        self.assertEqual(pairs, [("DUPLIN", "ALBE")])

    def test_legacy_precinct_requires_single_county(self) -> None:
        with self.assertRaises(ValueError):
            _normalize_precincts({"precincts": ["ALBE"]})
        pairs = _normalize_precincts(
            {"counties": ["DUPLIN"], "precincts": ["ALBE"]}
        )
        self.assertEqual(pairs, [("DUPLIN", "ALBE")])


class TestFeaturePredicates(unittest.TestCase):
    def test_primary_fighter_preset(self) -> None:
        sql = feature_predicate_sql(
            {"field": "primaryFighter", "op": "eq", "value": 1}
        )
        self.assertIn("primary_propensity_raw >=", sql)

    def test_composite_gte(self) -> None:
        sql = feature_predicate_sql(
            {"field": "gopLoyaltyComposite", "op": "gte", "value": 0.7}
        )
        self.assertIn("gop_loyalty_composite", sql)
        self.assertIn(">= 0.7", sql)

    def test_features_all_bucket(self) -> None:
        clauses = build_feature_where_clauses(
            {
                "all": [
                    {"field": "primaryPropensityRaw", "op": "gte", "value": 0.667},
                    {"field": "gopLoyaltyComposite", "op": "gte", "value": 0.7},
                ]
            }
        )
        self.assertEqual(len(clauses), 1)
        self.assertIn("AND", clauses[0])


class TestFilterValidation(unittest.TestCase):
    def _base_filter(self) -> dict:
        return {
            "version": FILTER_VERSION,
            "state": "NC",
            "featureSet": FEATURE_SET,
            "bandSchemaVersion": BAND_SCHEMA_VERSION,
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
            "output": {"columnSet": "walk_list", "maxRows": 5000},
        }

    def test_valid_v2_filter(self) -> None:
        f = self._base_filter()
        f["features"] = {
            "all": [{"field": "primaryFighter", "op": "eq", "value": 1}]
        }
        warnings = validate_filter(f)
        self.assertIsInstance(warnings, list)

    def test_rejects_unknown_feature(self) -> None:
        f = self._base_filter()
        f["features"] = {"all": [{"field": "bogus", "op": "gte", "value": 1}]}
        with self.assertRaises(ValueError):
            validate_filter(f)

    def test_brief_column_set(self) -> None:
        f = self._base_filter()
        f["output"]["columnSet"] = "brief"
        validate_filter(f)


class TestSqlGeneration(unittest.TestCase):
    def test_primary_fighter_uses_simple_sql(self) -> None:
        f = {
            "version": 2,
            "state": "NC",
            "geography": {"congressionalDistricts": ["03"]},
            "registration": {"status": ["A"], "party": ["REP"]},
            "features": {
                "all": [{"field": "primaryFighter", "op": "eq", "value": 1}]
            },
            "output": {"columnSet": "walk_list"},
        }
        self.assertTrue(_uses_features(f))
        sql, _ = build_pull_select(f)
        self.assertNotIn("voter_scored", sql)
        self.assertIn("filtered AS", sql)
        self.assertIn("feat_0", sql)
        self.assertIn("INNER JOIN filtered f", sql)

    def test_loyalty_uses_full_cte(self) -> None:
        f = {
            "state": "NC",
            "geography": {"congressionalDistricts": ["03"]},
            "registration": {"status": ["A"], "party": ["REP"]},
            "features": {
                "all": [{"field": "gopLoyaltyComposite", "op": "gte", "value": 0.7}]
            },
            "output": {"columnSet": "walk_list"},
        }
        sql, _ = build_pull_select(f)
        self.assertIn("voter_scored", sql)
        self.assertIn("WITH", sql)

    def test_no_feature_sql_plain(self) -> None:
        f = {
            "state": "NC",
            "geography": {"congressionalDistricts": ["03"]},
            "registration": {"status": ["A"]},
            "output": {"columnSet": "walk_list"},
        }
        sql, _ = build_pull_select(f)
        self.assertNotIn("voter_scored", sql)

    def test_precinct_pair_in_where(self) -> None:
        f = {
            "state": "NC",
            "geography": {
                "congressionalDistricts": ["03"],
                "precincts": [{"county": "DUPLIN", "precinct": "ALBE"}],
            },
            "registration": {"status": ["A"]},
            "output": {"columnSet": "walk_list"},
        }
        where = _registration_where_sql(f)
        self.assertIn("DUPLIN", where)
        self.assertIn("ALBE", where)

    def test_batch_election_cte_for_many_primaries(self) -> None:
        f = {
            "state": "NC",
            "geography": {"congressionalDistricts": ["03"]},
            "registration": {"status": ["A"], "party": ["REP"]},
            "elections": {
                "all": [
                    {"electionDesc": "03/03/2026 PRIMARY", "voted": True, "votedParty": ["REP"]},
                    {"electionDesc": "03/05/2024 PRIMARY", "voted": True, "votedParty": ["REP"]},
                ]
            },
            "features": {
                "all": [{"field": "primaryFighter", "op": "eq", "value": 1}]
            },
            "output": {"columnSet": "walk_list"},
        }
        ctes, alias = _build_election_cte_chain(f)
        joined = "\n".join(ctes)
        self.assertEqual(alias, "election_all")
        self.assertIn("election_all AS", joined)
        self.assertIn("HAVING COUNT(DISTINCT vh.election_desc) = 2", joined)
        self.assertNotIn("elec_0", joined)

    def test_batch_election_exists_clause(self) -> None:
        f = {
            "state": "NC",
            "geography": {"congressionalDistricts": ["03"]},
            "registration": {"status": ["A"], "party": ["REP"]},
            "elections": {
                "all": [
                    {"electionDesc": "03/03/2026 PRIMARY", "voted": True, "votedParty": ["REP"]},
                    {"electionDesc": "11/05/2024 GENERAL", "voted": True, "votedParty": ["REP"]},
                ]
            },
            "output": {"columnSet": "walk_list"},
        }
        where = _registration_where_sql(f)
        self.assertIn("HAVING COUNT(DISTINCT vh.election_desc) = 2", where)
        self.assertNotIn("EXISTS (SELECT 1 FROM voter_history", where)

    def test_brief_aggregate_sql(self) -> None:
        f = {
            "state": "NC",
            "geography": {"congressionalDistricts": ["03"]},
            "registration": {"status": ["A"]},
            "output": {"columnSet": "brief"},
        }
        sql, _ = build_pull_select(f)
        self.assertIn("GROUP BY", sql)
        self.assertIn("voter_count", sql)


class TestFeatureAdjudication(unittest.TestCase):
    def test_collapses_overlapping_propensity(self) -> None:
        features = {
            "all": [
                {"field": "primaryFighter", "op": "eq", "value": 1},
                {"field": "primaryPropensityRaw", "op": "gte", "value": 0.333},
                {"field": "primaryPropensityRaw", "op": "gte", "value": 0.667},
            ]
        }
        adj, notes = adjudicate_features(features)
        self.assertEqual(len(adj["all"]), 1)
        self.assertEqual(adj["all"][0]["field"], "primaryFighter")
        self.assertTrue(any("Propensity bands adjudicated" in n for n in notes))

    def test_merges_loyalty_thresholds(self) -> None:
        features = {
            "all": [
                {"field": "gopLoyaltyComposite", "op": "gte", "value": 0.5},
                {"field": "gopLoyaltyComposite", "op": "gte", "value": 0.7},
            ]
        }
        adj, notes = adjudicate_features(features)
        self.assertEqual(len(adj["all"]), 1)
        self.assertEqual(adj["all"][0]["value"], 0.7)
        self.assertTrue(notes)

    def test_prepare_filter_dedupes_elections(self) -> None:
        doc = {
            "features": {"all": []},
            "elections": {
                "all": [
                    {"electionDesc": "11/05/2024 GENERAL", "voted": True},
                    {"electionDesc": "11/05/2024 GENERAL", "voted": True},
                ]
            },
        }
        _, notes = prepare_filter(doc)
        self.assertTrue(any("Duplicate" in n for n in notes))


class TestSqlTimeout(unittest.TestCase):
    def test_timeout_prefixes_plain_select(self) -> None:
        wrapped = _apply_sql_timeout("SELECT 1", timeout_sec=90)
        self.assertIn("_rinx_timeout", wrapped)
        self.assertIn("90s", wrapped)

    def test_timeout_merges_existing_with(self) -> None:
        inner = "WITH filtered AS (SELECT 1) SELECT * FROM filtered"
        wrapped = _apply_sql_timeout(inner, timeout_sec=120)
        self.assertTrue(wrapped.lower().startswith("with _rinx_timeout"))
        self.assertIn("filtered AS", wrapped)


if __name__ == "__main__":
    unittest.main()