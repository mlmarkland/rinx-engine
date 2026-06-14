import asyncio
import os
import unittest
from unittest.mock import MagicMock, patch

from anedot_webhook import (
    DEFAULT_SECRET_ID,
    STUB_MODE,
    STUB_PATH,
    load_webhook_secret,
    secret_id,
    stub_payload,
    webhook_secret_configured,
)
from main import anedot_webhook_validation_stub


class AnedotWebhookStubTests(unittest.TestCase):
    def test_stub_payload_shape(self) -> None:
        load_webhook_secret.cache_clear()
        with patch.dict(os.environ, {}, clear=True):
            body = stub_payload()
        self.assertTrue(body["ok"])
        self.assertEqual(body["mode"], STUB_MODE)
        self.assertEqual(body["path"], STUB_PATH)
        self.assertIn("PR-17", body["message"])
        self.assertNotIn("secretConfigured", body)

    def test_default_secret_id(self) -> None:
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(secret_id(), DEFAULT_SECRET_ID)

    def test_load_secret_from_env(self) -> None:
        load_webhook_secret.cache_clear()
        with patch.dict(os.environ, {"RINX_ANEDOT_WEBHOOK_SECRET": "test-secret"}, clear=True):
            self.assertEqual(load_webhook_secret(), "test-secret")
            self.assertTrue(webhook_secret_configured())

    def test_stub_payload_includes_secret_flag_when_configured(self) -> None:
        load_webhook_secret.cache_clear()
        with patch.dict(os.environ, {"RINX_ANEDOT_WEBHOOK_SECRET": "test-secret"}, clear=True):
            body = stub_payload()
        self.assertTrue(body.get("secretConfigured"))

    def test_get_returns_json_stub(self) -> None:
        result = asyncio.run(anedot_webhook_validation_stub())
        self.assertEqual(result, stub_payload())

    def test_head_returns_empty_200(self) -> None:
        from main import anedot_webhook_validation_head

        result = asyncio.run(anedot_webhook_validation_head())
        self.assertEqual(result.status_code, 200)


if __name__ == "__main__":
    unittest.main()