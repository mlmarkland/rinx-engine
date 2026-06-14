import asyncio
import unittest
from unittest.mock import MagicMock

from anedot_webhook import STUB_MODE, STUB_PATH, stub_payload
from main import anedot_webhook_validation_stub


class AnedotWebhookStubTests(unittest.TestCase):
    def test_stub_payload_shape(self) -> None:
        body = stub_payload()
        self.assertTrue(body["ok"])
        self.assertEqual(body["mode"], STUB_MODE)
        self.assertEqual(body["path"], STUB_PATH)
        self.assertIn("PR-17", body["message"])

    def test_get_returns_json_stub(self) -> None:
        result = asyncio.run(anedot_webhook_validation_stub())
        self.assertEqual(result, stub_payload())

    def test_head_returns_empty_200(self) -> None:
        from main import anedot_webhook_validation_head

        result = asyncio.run(anedot_webhook_validation_head())
        self.assertEqual(result.status_code, 200)


if __name__ == "__main__":
    unittest.main()