"""Anedot webhook ingress — validation stub until PR-17 full ingest."""
from __future__ import annotations

from typing import Any

STUB_MODE = "validation_stub"
STUB_PATH = "/v1/ingest/anedot/webhook"


def stub_payload() -> dict[str, Any]:
    return {
        "ok": True,
        "mode": STUB_MODE,
        "message": "Anedot URL validation OK. Full ingest handler is PR-17.",
        "path": STUB_PATH,
    }