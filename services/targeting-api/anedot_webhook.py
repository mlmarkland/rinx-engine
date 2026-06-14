"""Anedot webhook ingress — validation stub until PR-17 full ingest."""
from __future__ import annotations

import json
import os
from functools import lru_cache
from typing import Any

STUB_MODE = "validation_stub"
STUB_PATH = "/v1/ingest/anedot/webhook"
DEFAULT_SECRET_ID = "rinx-anedot-webhook"
SECRET_JSON_KEYS = ("rinx-anedot-webhook", "webhookSecret", "secret", "apiKey", "key")


def secret_id() -> str:
    return (os.environ.get("RINX_ANEDOT_WEBHOOK_SECRET_ID") or DEFAULT_SECRET_ID).strip()


@lru_cache(maxsize=1)
def load_webhook_secret() -> str | None:
    """Load Anedot signing secret from env or Secrets Manager (never log the value)."""
    env = (os.environ.get("RINX_ANEDOT_WEBHOOK_SECRET") or "").strip()
    if env:
        return env
    sid = secret_id()
    if not sid:
        return None
    try:
        import boto3

        client = boto3.client("secretsmanager", region_name=os.environ.get("AWS_REGION", "us-east-1"))
        raw = client.get_secret_value(SecretId=sid).get("SecretString") or ""
        if not raw:
            return None
        try:
            doc = json.loads(raw)
            if isinstance(doc, dict):
                for field in SECRET_JSON_KEYS:
                    val = doc.get(field)
                    if val:
                        return str(val).strip()
        except json.JSONDecodeError:
            pass
        return raw.strip()
    except Exception:
        return None


def webhook_secret_configured() -> bool:
    return bool(load_webhook_secret())


def stub_payload() -> dict[str, Any]:
    payload: dict[str, Any] = {
        "ok": True,
        "mode": STUB_MODE,
        "message": "Anedot URL validation OK. Full ingest handler is PR-17.",
        "path": STUB_PATH,
    }
    if webhook_secret_configured():
        payload["secretConfigured"] = True
    return payload