"""PR-20d unit tests — segment definition row mapping (no Aurora)."""
from __future__ import annotations

import unittest

from staff_ops import _definition_row_to_api


class TestDefinitionRowToApi(unittest.TestCase):
    def test_maps_export_ids_and_filter(self) -> None:
        row = {
            "definition_id": "11111111-1111-1111-1111-111111111111",
            "name": "Wake GOP",
            "description": None,
            "state_code": "NC",
            "filter_json": '{"state":"NC","version":2}',
            "created_by": "alice@rinx.win",
            "created_at": "2026-06-13T12:00:00Z",
            "updated_at": "2026-06-13T12:05:00Z",
            "last_preview_count": 4200,
            "export_ids": "{aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa,bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb}",
            "last_row_count": 3900,
        }
        out = _definition_row_to_api(row)
        self.assertEqual(out["definitionId"], "11111111-1111-1111-1111-111111111111")
        self.assertEqual(out["name"], "Wake GOP")
        self.assertEqual(out["lastCount"], 4200)
        self.assertEqual(len(out["exportIds"]), 2)
        self.assertEqual(out["filter"]["state"], "NC")

    def test_falls_back_to_last_row_count(self) -> None:
        row = {
            "definition_id": "22222222-2222-2222-2222-222222222222",
            "name": "Test",
            "state_code": "NC",
            "filter_json": {},
            "created_by": "bob@rinx.win",
            "created_at": "2026-06-13T12:00:00Z",
            "updated_at": "2026-06-13T12:00:00Z",
            "last_preview_count": None,
            "export_ids": [],
            "last_row_count": 900,
        }
        out = _definition_row_to_api(row)
        self.assertEqual(out["lastCount"], 900)


if __name__ == "__main__":
    unittest.main()