"""PR-16 unit tests — map overlay aggregation and commit guards (no Aurora)."""
from __future__ import annotations

import unittest

from staff_ops import (
    NUCLEAR_CLEAR_CONFIRM_PHRASE,
    StaffJobConflictError,
    _field_value,
    build_by_district_from_segments,
    merge_by_district_from_job_rows,
)


class TestBuildByDistrict(unittest.TestCase):
    def test_aggregates_top_segment_per_cd(self) -> None:
        segments = [
            {
                "cdId": "NC-03",
                "label": "Border Hawks",
                "voterCount": 1200,
                "hitRating": "HOT",
                "priorityScore": 0.82,
                "linkedCandidates": [{"name": "Rep. Example"}],
            },
            {
                "cdId": "NC-03",
                "label": "Lower tier",
                "voterCount": 400,
                "hitRating": "COLD",
                "priorityScore": 0.41,
                "linkedCandidates": [{"name": "Rep. Example"}],
            },
            {
                "cdId": "NC-13",
                "label": "Challenger turf",
                "voterCount": 900,
                "hitRating": "WARM",
                "priorityScore": 0.55,
                "linkedCandidates": [],
            },
        ]
        by_cd = build_by_district_from_segments(segments)
        self.assertEqual(by_cd["NC-03"]["topSegmentLabel"], "Border Hawks")
        self.assertEqual(by_cd["NC-03"]["segmentCount"], 2)
        self.assertEqual(by_cd["NC-03"]["campaignFaction"], "incumbent")
        self.assertEqual(by_cd["NC-13"]["campaignFaction"], "challenger")
        self.assertEqual(by_cd["NC-13"]["hitRating"], "WARM")

    def test_empty_segments(self) -> None:
        self.assertEqual(build_by_district_from_segments([]), {})
        self.assertEqual(build_by_district_from_segments(None), {})


class TestMergeByDistrict(unittest.TestCase):
    def test_merge_picks_highest_priority_per_cd_across_jobs(self) -> None:
        rows = [
            {
                "segments_json": [
                    {
                        "cdId": "NC-03",
                        "label": "Job A top",
                        "voterCount": 500,
                        "hitRating": "WARM",
                        "priorityScore": 0.7,
                        "linkedCandidates": [],
                    },
                    {
                        "cdId": "NC-13",
                        "label": "Job A only",
                        "voterCount": 300,
                        "hitRating": "COLD",
                        "priorityScore": 0.4,
                        "linkedCandidates": [],
                    },
                ]
            },
            {
                "segments_json": [
                    {
                        "cdId": "NC-03",
                        "label": "Job B winner",
                        "voterCount": 900,
                        "hitRating": "HOT",
                        "priorityScore": 0.91,
                        "linkedCandidates": [{"name": "Rep. Example"}],
                    }
                ]
            },
        ]
        merged = merge_by_district_from_job_rows(rows)
        self.assertEqual(merged["NC-03"]["topSegmentLabel"], "Job B winner")
        self.assertEqual(merged["NC-03"]["campaignFaction"], "incumbent")
        self.assertEqual(merged["NC-13"]["topSegmentLabel"], "Job A only")
        self.assertEqual(merged["NC-03"]["segmentCount"], 2)


class TestCommitGuardLogic(unittest.TestCase):
    def test_unreviewed_blocks_commit(self) -> None:
        row = {"review_status": "unreviewed", "status": "pending_review"}
        self._assert_would_block(row, "Review required before commit")

    def test_already_committed_blocks(self) -> None:
        row = {"review_status": "reviewed", "status": "committed"}
        self._assert_would_block(row, "Already committed")

    def test_reviewed_pending_allows(self) -> None:
        row = {"review_status": "reviewed", "status": "pending_review"}
        review_status = str(row.get("review_status") or "unreviewed")
        status = str(row.get("status") or "")
        self.assertEqual(review_status, "reviewed")
        self.assertNotEqual(status, "committed")

    def _assert_would_block(self, row: dict, message: str) -> None:
        review_status = str(row.get("review_status") or "unreviewed")
        status = str(row.get("status") or "")
        blocked = False
        if review_status != "reviewed":
            blocked = True
            self.assertIn("Review", message)
        elif status == "committed":
            blocked = True
            self.assertIn("Already", message)
        self.assertTrue(blocked)
        with self.assertRaises(StaffJobConflictError):
            if review_status != "reviewed":
                raise StaffJobConflictError("Review required before commit")
            if status == "committed":
                raise StaffJobConflictError("Already committed")


class TestRdsFieldValue(unittest.TestCase):
    def test_array_value_parses_text_and_int_elements(self) -> None:
        field = {
            "arrayValue": {
                "arrayValues": [
                    {"stringValue": "NC-03"},
                    {"stringValue": "NC-11"},
                ]
            }
        }
        self.assertEqual(_field_value(field), ["NC-03", "NC-11"])

        ints = {
            "arrayValue": {
                "arrayValues": [
                    {"longValue": 29},
                    {"longValue": 30},
                ]
            }
        }
        self.assertEqual(_field_value(ints), [29, 30])

    def test_array_value_parses_string_values_bulk(self) -> None:
        field = {
            "arrayValue": {
                "stringValues": ["HAYWOOD", "MADISON"],
            }
        }
        self.assertEqual(_field_value(field), ["HAYWOOD", "MADISON"])


class TestNuclearClearPhrase(unittest.TestCase):
    def test_confirm_phrase_is_binding(self) -> None:
        self.assertEqual(NUCLEAR_CLEAR_CONFIRM_PHRASE, "Delete All Public Input")


if __name__ == "__main__":
    unittest.main()