"""Dynamic elastic COG/KYC resolver — violence continuity (machine + human planes)."""
from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_APP_DIR = Path(__file__).resolve().parent


def _resolve_infra_dir() -> Path:
    override = (os.environ.get("RINX_INFRA_DIR") or "").strip()
    if override:
        return Path(override)
    candidates = [_APP_DIR / "infra", _APP_DIR.parent.parent / "infra"]
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    return _APP_DIR / "infra"


_INFRA = _resolve_infra_dir()

CONTINUITY_STANDBY = "standby"
CONTINUITY_ACTIVE = "active"

_EVENT_TYPES = frozenset(
    {
        "continuity_mode_active",
        "continuity_mode_standby",
        "principal_heartbeat",
        "cog_gate_fired",
        "cog_holder_alerted",
        "cog_gate_satisfied",
        "cog_escalation_widen",
        "cog_kyc_blocked_action",
        "cog_trace_published",
    }
)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_json(path: Path) -> dict[str, Any]:
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def load_gate_catalog() -> dict[str, Any]:
    override = (os.environ.get("RINX_COG_GATE_CATALOG_PATH") or "").strip()
    path = Path(override) if override else _INFRA / "cog-gate-catalog.json"
    return _load_json(path)


def load_policy() -> dict[str, Any]:
    override = (os.environ.get("RINX_COG_POLICY_PATH") or "").strip()
    path = Path(override) if override else _INFRA / "cog-policy.json"
    return _load_json(path)


def load_holder_registry() -> dict[str, Any]:
    raw = (os.environ.get("RINX_COG_REGISTRY_JSON") or "").strip()
    if raw:
        return json.loads(raw)
    override = (os.environ.get("RINX_COG_REGISTRY_PATH") or "").strip()
    if override and Path(override).is_file():
        return _load_json(Path(override))
    try:
        import boto3

        secret_id = (os.environ.get("RINX_COG_REGISTRY_SECRET") or "rinx/cog-registry").strip()
        client = boto3.client("secretsmanager", region_name=os.environ.get("AWS_REGION", "us-east-1"))
        resp = client.get_secret_value(SecretId=secret_id)
        return json.loads(resp.get("SecretString") or "{}")
    except Exception:
        return {"version": "0", "holders": []}


def _state_path() -> Path:
    override = (os.environ.get("RINX_COG_STATE_PATH") or "").strip()
    if override:
        return Path(override)
    return _INFRA / "cog-state.json"


def load_state() -> dict[str, Any]:
    env_mode = (os.environ.get("RINX_CONTINUITY_MODE") or "").strip().lower()
    path = _state_path()
    if path.is_file():
        return _load_json(path)
    state = {
        "continuityMode": CONTINUITY_STANDBY,
        "activatedAt": None,
        "activatedBy": None,
        "lastHeartbeatAt": None,
        "heartbeatCount": 0,
        "events": [],
    }
    if env_mode in {CONTINUITY_ACTIVE, CONTINUITY_STANDBY}:
        state["continuityMode"] = env_mode
    return state


def save_state(state: dict[str, Any]) -> None:
    path = _state_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)
        f.write("\n")
    _sync_state_s3(state)


def _sync_state_s3(state: dict[str, Any]) -> None:
    bucket = (os.environ.get("RINX_COG_S3_BUCKET") or "rinx-s3-nc-vote-data-bucket-1").strip()
    if os.environ.get("RINX_COG_S3_SYNC", "1").strip() in {"0", "false", "no"}:
        return
    try:
        import boto3

        key = (os.environ.get("RINX_COG_STATE_S3_KEY") or "ops/cog/state.json").strip()
        body = json.dumps(state, indent=2).encode("utf-8")
        boto3.client("s3", region_name=os.environ.get("AWS_REGION", "us-east-1")).put_object(
            Bucket=bucket,
            Key=key,
            Body=body,
            ContentType="application/json",
        )
    except Exception:
        pass


def append_event(state: dict[str, Any], event_type: str, detail: dict[str, Any] | None = None) -> dict[str, Any]:
    if event_type not in _EVENT_TYPES:
        raise ValueError(f"unknown event type: {event_type}")
    entry = {"event": event_type, "ts": _utc_now(), "detail": detail or {}}
    events = state.setdefault("events", [])
    events.append(entry)
    if len(events) > 256:
        state["events"] = events[-256:]
    save_state(state)
    return entry


def get_continuity_mode() -> str:
    return load_state().get("continuityMode") or CONTINUITY_STANDBY


def activate_continuity(actor: str, reason: str) -> dict[str, Any]:
    state = load_state()
    state["continuityMode"] = CONTINUITY_ACTIVE
    state["activatedAt"] = _utc_now()
    state["activatedBy"] = actor
    state["activationReason"] = reason
    save_state(state)
    append_event(state, "continuity_mode_active", {"actor": actor, "reason": reason})
    return status_payload(state)


def standby_continuity(actor: str) -> dict[str, Any]:
    state = load_state()
    state["continuityMode"] = CONTINUITY_STANDBY
    state["deactivatedAt"] = _utc_now()
    state["deactivatedBy"] = actor
    save_state(state)
    append_event(state, "continuity_mode_standby", {"actor": actor})
    return status_payload(state)


def record_heartbeat(actor: str = "principal") -> dict[str, Any]:
    state = load_state()
    state["lastHeartbeatAt"] = _utc_now()
    state["heartbeatCount"] = int(state.get("heartbeatCount") or 0) + 1
    save_state(state)
    append_event(state, "principal_heartbeat", {"actor": actor})
    policy = load_policy()
    dead = policy.get("deadMan") or {}
    if dead.get("autoActivate") and _dead_man_triggered(state, policy):
        return activate_continuity("dead_man", "heartbeat_threshold_exceeded")
    return status_payload(state)


def _dead_man_triggered(state: dict[str, Any], policy: dict[str, Any]) -> bool:
    if state.get("continuityMode") == CONTINUITY_ACTIVE:
        return False
    last = state.get("lastHeartbeatAt")
    if not last:
        return False
    try:
        last_dt = datetime.fromisoformat(last.replace("Z", "+00:00"))
    except ValueError:
        return False
    dead = policy.get("deadMan") or {}
    interval_h = float(dead.get("heartbeatIntervalHours") or 24)
    threshold = int(dead.get("missThreshold") or 3)
    elapsed_h = (datetime.now(timezone.utc) - last_dt).total_seconds() / 3600.0
    return elapsed_h >= interval_h * threshold


def _gate_by_id(catalog: dict[str, Any], gate_id: str) -> dict[str, Any] | None:
    for gate in catalog.get("gates") or []:
        if gate.get("id") == gate_id:
            return gate
    return None


def _holder_covers(holder: dict[str, Any], required: set[str]) -> bool:
    caps = set(holder.get("capabilities") or [])
    return required.issubset(caps)


def _minimum_sufficient_holders(
    holders: list[dict[str, Any]],
    required: set[str],
    widen_level: int,
) -> list[dict[str, Any]]:
    eligible = [h for h in holders if _holder_covers(h, required)]
    eligible = [h for h in eligible if int(h.get("wideningRank") or 0) <= widen_level]
    eligible.sort(
        key=lambda h: (
            0 if h.get("rinxAware") else 1,
            int(h.get("priority") or 99),
            str(h.get("holderId") or ""),
        )
    )
    if not eligible:
        return []

    chosen: list[dict[str, Any]] = []
    covered: set[str] = set()
    for holder in eligible:
        new_caps = set(holder.get("capabilities") or []) & required
        if new_caps - covered:
            chosen.append(holder)
            covered |= new_caps
        if covered >= required:
            break
    if covered >= required:
        return chosen

    for holder in eligible:
        if holder not in chosen:
            chosen.append(holder)
        if set().union(*(set(h.get("capabilities") or []) for h in chosen)) >= required:
            break
    return chosen


def resolve_gate(
    gate_id: str,
    attempt_id: str | None = None,
    widen_level: int = 0,
) -> dict[str, Any]:
    catalog = load_gate_catalog()
    policy = load_policy()
    registry = load_holder_registry()
    gate = _gate_by_id(catalog, gate_id)
    if not gate:
        raise ValueError(f"unknown gate: {gate_id}")

    required = set(gate.get("requiredCapabilities") or [])
    holders = registry.get("holders") or []
    selected = _minimum_sufficient_holders(holders, required, widen_level)

    attempt = attempt_id or str(uuid.uuid4())
    ttl_hours = int((selected[0] if selected else {}).get("ttlHours") or policy.get("defaultTtlHours") or 48)
    templates = policy.get("alertTemplates") or {}
    template_key = f"continuity_gate_{gate_id}"
    template = templates.get(template_key) or templates.get("continuity_gate_default") or ""
    alert_text = template.format(
        gate_id=gate_id,
        attempt_id=attempt,
        ttl_hours=ttl_hours,
    )

    state = load_state()
    append_event(
        state,
        "cog_gate_fired",
        {"gateId": gate_id, "attemptId": attempt, "widenLevel": widen_level},
    )
    if selected:
        append_event(
            state,
            "cog_holder_alerted",
            {
                "gateId": gate_id,
                "attemptId": attempt,
                "holderIds": [h.get("holderId") for h in selected],
                "latentCount": sum(1 for h in selected if not h.get("rinxAware")),
            },
        )

    return {
        "gateId": gate_id,
        "attemptId": attempt,
        "continuityMode": get_continuity_mode(),
        "widenLevel": widen_level,
        "requiredCapabilities": sorted(required),
        "holders": [
            {
                "holderId": h.get("holderId"),
                "rinxAware": bool(h.get("rinxAware")),
                "alertChannels": h.get("alertChannels") or [],
                "ttlHours": int(h.get("ttlHours") or ttl_hours),
            }
            for h in selected
        ],
        "alertText": alert_text,
        "resolver": "api",
        "machinePlaneBlocked": bool(gate.get("blocksMachinePlane")),
        "swarmDelegable": bool(gate.get("swarmDelegable")),
    }


def satisfy_gate(gate_id: str, attempt_id: str, holder_id: str, actor: str) -> dict[str, Any]:
    state = load_state()
    append_event(
        state,
        "cog_gate_satisfied",
        {"gateId": gate_id, "attemptId": attempt_id, "holderId": holder_id, "actor": actor},
    )
    return {"ok": True, "gateId": gate_id, "attemptId": attempt_id, "holderId": holder_id}


def widen_gate(gate_id: str, attempt_id: str) -> dict[str, Any]:
    state = load_state()
    widen_level = 1 + sum(
        1
        for e in state.get("events") or []
        if e.get("event") == "cog_escalation_widen"
        and (e.get("detail") or {}).get("gateId") == gate_id
        and (e.get("detail") or {}).get("attemptId") == attempt_id
    )
    append_event(
        state,
        "cog_escalation_widen",
        {"gateId": gate_id, "attemptId": attempt_id, "widenLevel": widen_level},
    )
    return resolve_gate(gate_id, attempt_id=attempt_id, widen_level=widen_level)


def status_payload(state: dict[str, Any] | None = None) -> dict[str, Any]:
    state = state or load_state()
    policy = load_policy()
    catalog = load_gate_catalog()
    registry = load_holder_registry()
    return {
        "continuityMode": state.get("continuityMode") or CONTINUITY_STANDBY,
        "activatedAt": state.get("activatedAt"),
        "activatedBy": state.get("activatedBy"),
        "lastHeartbeatAt": state.get("lastHeartbeatAt"),
        "heartbeatCount": state.get("heartbeatCount") or 0,
        "deadMan": policy.get("deadMan"),
        "gateCount": len(catalog.get("gates") or []),
        "holderCount": len(registry.get("holders") or []),
        "recentEvents": (state.get("events") or [])[-12:],
        "machinePlaneChecklist": policy.get("machinePlaneChecklist") or [],
    }