import json
import unittest
from pathlib import Path

from county_pres_results import (
    build_county_fips_index,
    diff_county_sets,
    export_json,
    ingest_state_from_medsl,
    is_trump_republican,
    normalize_fips,
    parse_medsl_file,
)

FIXTURE = Path(__file__).resolve().parents[2] / "data" / "reference" / "fixtures" / "countypres_nc_sample.csv"
REPO = Path(__file__).resolve().parents[2]


class CountyPresResultsTests(unittest.TestCase):
    def test_trump_party_filter(self):
        self.assertTrue(is_trump_republican("Donald J. Trump", "republican"))
        self.assertFalse(is_trump_republican("Joseph R. Biden", "democrat"))

    def test_normalize_fips_nc(self):
        self.assertEqual(normalize_fips("NC", "37001"), "37001")
        self.assertEqual(normalize_fips("NC", "079"), "37079")

    def test_parse_only_2020_and_2024(self):
        rows = parse_medsl_file(FIXTURE, state_code="NC")
        years = {row.election_year for row in rows.values()}
        self.assertEqual(years, {2020, 2024})
        self.assertEqual(len(rows), 4)  # 2 counties x 2 years
        alamance_2024 = rows[("37001", 2024)]
        self.assertAlmostEqual(alamance_2024.trump_pct, 38000 / 75000, places=4)
        self.assertEqual(alamance_2024.data_source, "medsl")

    def test_fips_index_from_fixture(self):
        index = build_county_fips_index(FIXTURE, state_code="NC")
        self.assertEqual(index["ALAMANCE"], "37001")
        self.assertEqual(index["GREENE"], "37079")

    def test_expected_county_diff(self):
        rows = parse_medsl_file(FIXTURE, state_code="NC")
        expected = {"ALAMANCE", "GREENE", "WAKE"}
        diff = diff_county_sets(rows, expected, year=2024)
        self.assertIn("WAKE", diff["missing_from_medsl"])

    def test_ingest_export_json(self):
        report = ingest_state_from_medsl(
            FIXTURE,
            state_code="NC",
            repo_root=REPO,
            use_wikipedia=False,
        )
        payload = export_json(report)
        self.assertEqual(payload["state"], "NC")
        self.assertEqual(payload["electionYears"], [2020, 2024])
        self.assertGreaterEqual(payload["rowCount"], 2)
        json.dumps(payload)


if __name__ == "__main__":
    unittest.main()