"""Merkle-anchored COG holder attestation trace — hardline fallback B."""
from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_APP_DIR = Path(__file__).resolve().parent


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _leaf_hash(holder_id: str, capabilities: list[str], version: str) -> str:
    payload = json.dumps(
        {"holderId": holder_id, "capabilities": sorted(capabilities), "version": version},
        separators=(",", ":"),
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _merkle_root(leaves: list[str]) -> str:
    if not leaves:
        return hashlib.sha256(b"").hexdigest()
    layer = leaves[:]
    while len(layer) > 1:
        if len(layer) % 2 == 1:
            layer.append(layer[-1])
        next_layer: list[str] = []
        for i in range(0, len(layer), 2):
            combined = (layer[i] + layer[i + 1]).encode("utf-8")
            next_layer.append(hashlib.sha256(combined).hexdigest())
        layer = next_layer
    return layer[0]


def build_trace_from_registry(registry: dict[str, Any], policy_version: str = "1.0.0") -> dict[str, Any]:
    holders = registry.get("holders") or []
    leaves = []
    for h in holders:
        hid = str(h.get("holderId") or "")
        caps = [str(c) for c in (h.get("capabilities") or [])]
        if not hid:
            continue
        leaves.append(_leaf_hash(hid, caps, policy_version))
    leaves.sort()
    root = _merkle_root(leaves)
    return {
        "version": policy_version,
        "publishedAt": _utc_now(),
        "leafCount": len(leaves),
        "merkleRoot": root,
        "leaves": leaves,
    }


def verify_trace(trace: dict[str, Any]) -> bool:
    leaves = trace.get("leaves") or []
    expected = trace.get("merkleRoot")
    if not expected:
        return False
    return _merkle_root(list(leaves)) == expected


def trace_dir() -> Path:
    override = (os.environ.get("RINX_COG_TRACE_DIR") or "").strip()
    if override:
        return Path(override)
    for candidate in (
        _APP_DIR / "cog-trace",
        _APP_DIR.parent.parent / "infra" / "cog-trace",
    ):
        if candidate.is_dir() or not candidate.exists():
            return candidate
    return _APP_DIR / "cog-trace"


def publish_trace(trace: dict[str, Any]) -> dict[str, Any]:
    trace_dir().mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    path = trace_dir() / f"trace-{ts}.json"
    with path.open("w", encoding="utf-8") as f:
        json.dump(trace, f, indent=2)
        f.write("\n")
    latest = trace_dir() / "trace-latest.json"
    with latest.open("w", encoding="utf-8") as f:
        json.dump(trace, f, indent=2)
        f.write("\n")
    _sync_trace_s3(trace, ts)
    return {"ok": True, "path": str(path), "merkleRoot": trace.get("merkleRoot"), "publishedAt": trace.get("publishedAt")}


def _sync_trace_s3(trace: dict[str, Any], ts: str) -> None:
    bucket = (os.environ.get("RINX_COG_S3_BUCKET") or "rinx-s3-nc-vote-data-bucket-1").strip()
    if os.environ.get("RINX_COG_S3_SYNC", "1").strip() in {"0", "false", "no"}:
        return
    try:
        import boto3

        prefix = (os.environ.get("RINX_COG_TRACE_S3_PREFIX") or "ops/cog/trace").strip()
        body = json.dumps(trace, indent=2).encode("utf-8")
        s3 = boto3.client("s3", region_name=os.environ.get("AWS_REGION", "us-east-1"))
        s3.put_object(Bucket=bucket, Key=f"{prefix}/trace-{ts}.json", Body=body, ContentType="application/json")
        s3.put_object(Bucket=bucket, Key=f"{prefix}/trace-latest.json", Body=body, ContentType="application/json")
    except Exception:
        pass


def load_latest_trace() -> dict[str, Any] | None:
    latest = trace_dir() / "trace-latest.json"
    if latest.is_file():
        with latest.open(encoding="utf-8") as f:
            return json.load(f)
    return None