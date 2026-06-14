"""Task 12 unit tests — supporter session helpers (in-memory, no Aurora)."""
from __future__ import annotations

import os
import unittest

import supporter_session as ss


class TestSupporterSession(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["RINX_SUPPORTER_SESSIONS"] = "0"
        ss.clear_memory_store()

    def tearDown(self) -> None:
        ss.clear_memory_store()
        os.environ.pop("RINX_SUPPORTER_SESSIONS", None)

    def test_mint_and_patch_role(self) -> None:
        row = ss.mint_session()
        sid = row["session_id"]
        self.assertEqual(row["role"], "unset")
        self.assertFalse(row["verified"])

        updated = ss.patch_session(sid, {"role": "operator", "roleSource": "sort_modal_choose"})
        self.assertEqual(updated["role"], "operator")
        self.assertEqual(updated["role_source"], "sort_modal_choose")

    def test_strike_list_requires_operator(self) -> None:
        row = ss.mint_session()
        sid = row["session_id"]
        with self.assertRaises(ValueError):
            ss.patch_session(sid, {"strikeList": [1, 2, 3]})

        ss.patch_session(sid, {"role": "operator"})
        updated = ss.patch_session(sid, {"strikeList": [5, 9]})
        self.assertEqual(updated["strike_list"], [5, 9])

    def test_verify_minimum_one_dollar(self) -> None:
        row = ss.mint_session()
        sid = row["session_id"]
        with self.assertRaises(ValueError):
            ss.mark_verified(sid, amount_usd=0.5, source="anedot_return")

        verified = ss.mark_verified(sid, amount_usd=1.0, source="anedot_return")
        self.assertTrue(verified["verified"])
        self.assertEqual(verified["verify_source"], "anedot_return")

    def test_verify_does_not_change_role(self) -> None:
        row = ss.mint_session()
        sid = row["session_id"]
        ss.patch_session(sid, {"role": "legacy", "roleSource": "sort_modal_default"})
        verified = ss.mark_verified(sid, amount_usd=47, recurring=True, source="anedot_return")
        self.assertEqual(verified["role"], "legacy")
        self.assertTrue(verified["verified"])

    def test_can_arm_matrix(self) -> None:
        self.assertFalse(ss.can_arm({"role": "legacy", "verified": True}))
        self.assertFalse(ss.can_arm({"role": "operator", "verified": False}))
        self.assertTrue(ss.can_arm({"role": "operator", "verified": True}))

    def test_session_payload_shape(self) -> None:
        row = ss.mint_session()
        payload = ss.session_payload(row)
        self.assertTrue(payload["ok"])
        self.assertIn("sessionId", payload)
        self.assertIn("strikeList", payload)
        self.assertIsInstance(payload["strikeList"], list)

    def test_principal_patron_key_env(self) -> None:
        os.environ["RINX_PRINCIPAL_PATRON_KEY"] = "test-principal-key"
        self.assertTrue(ss.verify_principal_patron_key("test-principal-key"))
        self.assertFalse(ss.verify_principal_patron_key("wrong"))
        os.environ.pop("RINX_PRINCIPAL_PATRON_KEY", None)


if __name__ == "__main__":
    unittest.main()