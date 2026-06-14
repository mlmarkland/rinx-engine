"""COG continuity resolver tests."""
from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

import cog_resolver as cr
import cog_trace as ct


class CogResolverTests(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory()
        self._state = Path(self._tmpdir.name) / "cog-state.json"
        os.environ["RINX_COG_STATE_PATH"] = str(self._state)
        os.environ["RINX_COG_S3_SYNC"] = "0"
        os.environ["RINX_CONTINUITY_MODE"] = "standby"
        os.environ["RINX_COG_REGISTRY_JSON"] = json.dumps(
            {
                "holders": [
                    {
                        "holderId": "H-aware-1",
                        "capabilities": ["fec_treasurer", "fec_counsel"],
                        "rinxAware": True,
                        "priority": 1,
                        "wideningRank": 0,
                        "ttlHours": 48,
                    },
                    {
                        "holderId": "H-latent-1",
                        "capabilities": ["fec_counsel", "legal_counsel"],
                        "rinxAware": False,
                        "priority": 2,
                        "wideningRank": 1,
                        "ttlHours": 48,
                    },
                ]
            }
        )

    def tearDown(self):
        self._tmpdir.cleanup()
        for key in ("RINX_COG_STATE_PATH", "RINX_COG_S3_SYNC", "RINX_CONTINUITY_MODE", "RINX_COG_REGISTRY_JSON"):
            os.environ.pop(key, None)

    def test_activate_and_status(self):
        out = cr.activate_continuity("test-actor", "unit_test")
        self.assertEqual(out["continuityMode"], "active")
        self.assertEqual(cr.get_continuity_mode(), "active")

    def test_resolve_minimum_holders(self):
        cr.activate_continuity("test", "unit")
        os.environ["RINX_CONTINUITY_MODE"] = "active"
        result = cr.resolve_gate("fec_treasurer_sign")
        self.assertEqual(result["gateId"], "fec_treasurer_sign")
        ids = [h["holderId"] for h in result["holders"]]
        self.assertIn("H-aware-1", ids)

    def test_heartbeat_increments(self):
        cr.record_heartbeat("principal")
        state = cr.load_state()
        self.assertEqual(state["heartbeatCount"], 1)
        self.assertIsNotNone(state["lastHeartbeatAt"])

    def test_merkle_trace_roundtrip(self):
        registry = json.loads(os.environ["RINX_COG_REGISTRY_JSON"])
        trace = ct.build_trace_from_registry(registry)
        self.assertTrue(ct.verify_trace(trace))
        self.assertGreater(len(trace["merkleRoot"]), 16)


if __name__ == "__main__":
    unittest.main()