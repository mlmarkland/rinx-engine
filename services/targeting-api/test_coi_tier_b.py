"""PR-21b unit tests — Tier B COI engine (no Aurora)."""
from __future__ import annotations

import unittest

from coi_tier_b import (
    MAX_COI_COMPONENT_SIZE,
    _bounded_components,
    _union_find_components,
    build_edges,
    pearson,
    results_similarity,
)


class TestPearson(unittest.TestCase):
    def test_perfect_positive(self) -> None:
        self.assertAlmostEqual(pearson([1.0, 2.0, 3.0], [2.0, 4.0, 6.0]) or 0, 1.0)

    def test_uncorrelated_short(self) -> None:
        self.assertIsNone(pearson([1.0], [2.0]))

    def test_zero_variance(self) -> None:
        self.assertIsNone(pearson([1.0, 1.0, 1.0], [2.0, 3.0, 4.0]))


class TestResultsSimilarity(unittest.TestCase):
    def test_identical_years(self) -> None:
        a = {2020: 0.55, 2024: 0.60}
        self.assertAlmostEqual(results_similarity(a, a) or 0, 1.0)

    def test_missing_year(self) -> None:
        self.assertIsNone(results_similarity({2020: 0.5}, {2024: 0.6}))

    def test_large_gap(self) -> None:
        sim = results_similarity({2020: 0.40, 2024: 0.40}, {2020: 0.70, 2024: 0.70})
        self.assertIsNotNone(sim)
        assert sim is not None
        self.assertLess(sim, 0.5)


class TestUnionFind(unittest.TestCase):
    def test_chain_merges(self) -> None:
        nodes = ["a", "b", "c", "d"]
        edges = [("a", "b"), ("b", "c")]
        groups = _union_find_components(nodes, edges)
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0], ["a", "b", "c"])

    def test_singletons_excluded(self) -> None:
        groups = _union_find_components(["x", "y"], [])
        self.assertEqual(groups, [])

    def test_bounded_components_respect_max_size(self) -> None:
        chain = [
            {"a": f"n{i}", "b": f"n{i + 1}", "topScore": 1.0 - i * 0.01}
            for i in range(MAX_COI_COMPONENT_SIZE + 2)
        ]
        groups = _bounded_components(chain)
        self.assertTrue(all(len(g) <= MAX_COI_COMPONENT_SIZE for g in groups))
        self.assertGreaterEqual(len(groups), 2)


class TestBuildEdges(unittest.TestCase):
    def _fixture(self) -> tuple[list[str], dict[str, str], dict[str, list[str]], dict, dict]:
        fips_list = ["37001", "37003", "37005"]
        fips_to_name = {
            "37001": "ALAMANCE",
            "37003": "ALEXANDER",
            "37005": "ALLEGHANY",
        }
        adjacency = {
            "37001": ["37003"],
            "37003": ["37001", "37005"],
            "37005": ["37003"],
        }
        primary = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]
        behavior = {
            "ALAMANCE": {"primary": primary, "trump_file": [0.5, 0.55]},
            "ALEXANDER": {"primary": primary, "trump_file": [0.51, 0.56]},
            "ALLEGHANY": {"primary": [0.9, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], "trump_file": [0.2, 0.25]},
        }
        pres_pct = {
            "ALAMANCE": {2020: 0.50, 2024: 0.52},
            "ALEXANDER": {2020: 0.51, 2024: 0.53},
            "ALLEGHANY": {2020: 0.30, 2024: 0.32},
        }
        return fips_list, fips_to_name, adjacency, behavior, pres_pct

    def test_adjacent_high_corr_creates_edge(self) -> None:
        fips_list, fips_to_name, adjacency, behavior, pres_pct = self._fixture()
        edges = build_edges(
            fips_list=fips_list,
            fips_to_name=fips_to_name,
            adjacency=adjacency,
            behavior=behavior,
            pres_pct=pres_pct,
        )
        pairs = {(e["a"], e["b"]) for e in edges}
        self.assertIn(("37001", "37003"), pairs)
        self.assertGreaterEqual(len(edges), 1)

    def test_no_duplicate_undirected_edges(self) -> None:
        fips_list, fips_to_name, adjacency, behavior, pres_pct = self._fixture()
        edges = build_edges(
            fips_list=fips_list,
            fips_to_name=fips_to_name,
            adjacency=adjacency,
            behavior=behavior,
            pres_pct=pres_pct,
        )
        pairs = [(e["a"], e["b"]) for e in edges]
        self.assertEqual(len(pairs), len(set(pairs)))

    def test_weak_signal_skipped(self) -> None:
        fips_list = ["37001", "37003"]
        fips_to_name = {"37001": "ALAMANCE", "37003": "ALEXANDER"}
        adjacency = {"37001": ["37003"], "37003": ["37001"]}
        behavior = {
            "ALAMANCE": {"primary": [0.1, 0.9], "trump_file": [0.1, 0.9]},
            "ALEXANDER": {"primary": [0.9, 0.1], "trump_file": [0.9, 0.1]},
        }
        pres_pct = {
            "ALAMANCE": {2020: 0.40, 2024: 0.70},
            "ALEXANDER": {2020: 0.70, 2024: 0.40},
        }
        edges = build_edges(
            fips_list=fips_list,
            fips_to_name=fips_to_name,
            adjacency=adjacency,
            behavior=behavior,
            pres_pct=pres_pct,
        )
        self.assertEqual(edges, [])


if __name__ == "__main__":
    unittest.main()