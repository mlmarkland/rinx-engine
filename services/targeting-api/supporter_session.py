"""Supporter session v0 — role, patron verification, strike list (Task 12 / PR-12a)."""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any

from staff_ops import _parse_pg_array, _sql_int_array, _sql_json, _sql_literal, execute_sql, query_sql

COOKIE_NAME = "rinx_sid"
VALID_ROLES = frozenset({"unset", "operator", "legacy"})
PATCH_ROLES = frozenset({"operator", "legacy"})

_MEM: dict[str, dict[str, Any]] = {}


def supporter_sessions_enabled() -> bool:
    explicit = (os.environ.get("RINX_SUPPORTER_SESSIONS") or "").strip().lower()
    if explicit in {"0", "false", "no", "off"}:
        return False
    if explicit in {"1", "true", "yes", "on"}:
        return True
    from staff_ops import staff_ops_enabled

    return staff_ops_enabled()


def _utc_now_sql() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")


def _normalize_role(role: Any) -> str:
    r = str(role or "unset").strip().lower()
    return r if r in VALID_ROLES else "unset"


def _normalize_strike_list(raw: Any) -> list[int]:
    if raw is None:
        return []
    if isinstance(raw, list):
        out: list[int] = []
        for item in raw:
            try:
                out.append(int(item))
            except (TypeError, ValueError):
                continue
        return out
    if isinstance(raw, str):
        return [int(x) for x in _parse_pg_array(raw) if str(x).strip().isdigit()]
    return []


def _row_to_session(row: dict[str, Any]) -> dict[str, Any]:
    revoked = row.get("revoked_at")
    verified = bool(row.get("verified")) and not revoked
    return {
        "session_id": str(row.get("session_id") or ""),
        "role": _normalize_role(row.get("role")),
        "role_source": row.get("role_source"),
        "verified": verified,
        "verified_at": row.get("verified_at"),
        "verify_source": row.get("verify_source"),
        "verify_amount_usd": row.get("verify_amount_usd"),
        "verify_recurring": row.get("verify_recurring"),
        "cohort_seed": row.get("cohort_seed"),
        "strike_list": _normalize_strike_list(row.get("strike_list")),
        "last_job_id": row.get("last_job_id"),
        "revoked_at": revoked,
    }


def session_payload(session: dict[str, Any]) -> dict[str, Any]:
    cohort = session.get("cohort_seed")
    if isinstance(cohort, str):
        try:
            cohort = json.loads(cohort)
        except json.JSONDecodeError:
            cohort = None
    return {
        "ok": True,
        "sessionId": session.get("session_id"),
        "role": session.get("role", "unset"),
        "verified": session.get("verified") is True,
        "strikeList": session.get("strike_list") or [],
        "cohortSeed": cohort,
        "roleSource": session.get("role_source"),
        "verifiedAt": session.get("verified_at"),
        "verifyAmountUsd": session.get("verify_amount_usd"),
    }


def _mem_get(session_id: str) -> dict[str, Any] | None:
    row = _MEM.get(session_id)
    if not row:
        return None
    return dict(row)


def _mem_save(session: dict[str, Any]) -> dict[str, Any]:
    sid = str(session["session_id"])
    _MEM[sid] = dict(session)
    return _MEM[sid]


def get_session(session_id: str) -> dict[str, Any] | None:
    sid = str(session_id or "").strip()
    if not sid:
        return None

    if not supporter_sessions_enabled():
        return _mem_get(sid)

    rows = query_sql(
        f"""
        SELECT session_id, role, role_source, verified, verified_at, verify_source,
               verify_amount_usd, verify_recurring, cohort_seed, strike_list, last_job_id, revoked_at
        FROM staff_ops.supporter_sessions
        WHERE session_id = {_sql_literal(sid)}::uuid
          AND revoked_at IS NULL
        LIMIT 1
        """
    )
    if not rows:
        return None
    return _row_to_session(rows[0])


def touch_session(session_id: str) -> None:
    if not supporter_sessions_enabled():
        row = _mem_get(session_id)
        if row:
            row["last_seen_at"] = _utc_now_sql()
            _mem_save(row)
        return
    execute_sql(
        f"""
        UPDATE staff_ops.supporter_sessions
        SET last_seen_at = now(), updated_at = now()
        WHERE session_id = {_sql_literal(session_id)}::uuid
          AND revoked_at IS NULL
        """
    )


def mint_session() -> dict[str, Any]:
    session_id = str(uuid.uuid4())
    if not supporter_sessions_enabled():
        session = {
            "session_id": session_id,
            "role": "unset",
            "role_source": None,
            "verified": False,
            "verified_at": None,
            "verify_source": None,
            "verify_amount_usd": None,
            "verify_recurring": None,
            "cohort_seed": None,
            "strike_list": [],
            "last_job_id": None,
            "revoked_at": None,
        }
        return _mem_save(session)

    execute_sql(
        f"""
        INSERT INTO staff_ops.supporter_sessions (session_id)
        VALUES ({_sql_literal(session_id)}::uuid)
        """
    )
    row = get_session(session_id)
    if not row:
        raise RuntimeError("failed to mint supporter session")
    return row


def patch_session(session_id: str, patch: dict[str, Any]) -> dict[str, Any]:
    current = get_session(session_id)
    if not current:
        raise LookupError("session not found")

    role = current["role"]
    if "role" in patch and patch["role"] is not None:
        new_role = _normalize_role(patch["role"])
        if new_role not in PATCH_ROLES:
            raise ValueError("role must be operator or legacy")
        role = new_role

    strike_list = current["strike_list"]
    if "strikeList" in patch and patch["strikeList"] is not None:
        if role != "operator":
            raise ValueError("strikeList only allowed when role is operator")
        strike_list = _normalize_strike_list(patch["strikeList"])

    role_source = patch.get("roleSource", current.get("role_source"))
    cohort_seed = patch.get("cohortSeed", current.get("cohort_seed"))
    last_job_id = patch.get("lastJobId", current.get("last_job_id"))

    if not supporter_sessions_enabled():
        updated = {
            **current,
            "role": role,
            "role_source": role_source,
            "strike_list": strike_list,
            "cohort_seed": cohort_seed,
            "last_job_id": last_job_id,
        }
        return _mem_save(updated)

    sets = [
        f"role = {_sql_literal(role)}",
        f"role_source = {_sql_literal(role_source)}",
        f"strike_list = {_sql_int_array(strike_list)}",
        f"cohort_seed = {_sql_json(cohort_seed)}",
        f"last_job_id = {_sql_literal(last_job_id)}",
        "updated_at = now()",
        "last_seen_at = now()",
    ]
    execute_sql(
        f"""
        UPDATE staff_ops.supporter_sessions
        SET {", ".join(sets)}
        WHERE session_id = {_sql_literal(session_id)}::uuid
          AND revoked_at IS NULL
        """
    )
    row = get_session(session_id)
    if not row:
        raise LookupError("session not found after patch")
    return row


def mark_verified(
    session_id: str,
    *,
    amount_usd: float,
    recurring: bool = False,
    source: str,
    external_id: str | None = None,
) -> dict[str, Any]:
    if amount_usd < 1:
        raise ValueError("amountUsd must be >= 1")

    current = get_session(session_id)
    if not current:
        raise LookupError("session not found")

    if not supporter_sessions_enabled():
        updated = {
            **current,
            "verified": True,
            "verified_at": _utc_now_sql(),
            "verify_source": source,
            "verify_amount_usd": amount_usd,
            "verify_recurring": recurring,
        }
        return _mem_save(updated)

    execute_sql(
        f"""
        UPDATE staff_ops.supporter_sessions
        SET verified = true,
            verified_at = now(),
            verify_source = {_sql_literal(source)},
            verify_amount_usd = {float(amount_usd)},
            verify_recurring = {'true' if recurring else 'false'},
            updated_at = now(),
            last_seen_at = now()
        WHERE session_id = {_sql_literal(session_id)}::uuid
          AND revoked_at IS NULL
        """
    )
    execute_sql(
        f"""
        INSERT INTO staff_ops.donor_verifications
          (session_id, source, amount_usd, recurring, external_id)
        VALUES (
          {_sql_literal(session_id)}::uuid,
          {_sql_literal(source)},
          {float(amount_usd)},
          {'true' if recurring else 'false'},
          {_sql_literal(external_id)}
        )
        """
    )
    row = get_session(session_id)
    if not row:
        raise LookupError("session not found after verify")
    return row


def can_arm(session: dict[str, Any] | None) -> bool:
    if not session:
        return False
    return session.get("role") == "operator" and session.get("verified") is True


def principal_patron_key() -> str | None:
    """Break-glass principal patron bootstrap key (env or Secrets Manager)."""
    env = (os.environ.get("RINX_PRINCIPAL_PATRON_KEY") or "").strip()
    if env:
        return env
    secret_id = (os.environ.get("RINX_PRINCIPAL_PATRON_SECRET_ID") or "rinx/principal-patron-key").strip()
    if not secret_id:
        return None
    try:
        import boto3

        client = boto3.client("secretsmanager", region_name=os.environ.get("AWS_REGION", "us-east-1"))
        raw = client.get_secret_value(SecretId=secret_id).get("SecretString") or ""
        if not raw:
            return None
        try:
            doc = json.loads(raw)
            if isinstance(doc, dict):
                for field in ("key", "principalPatronKey", "apiKey"):
                    val = doc.get(field)
                    if val:
                        return str(val).strip()
        except json.JSONDecodeError:
            pass
        return raw.strip()
    except Exception:
        return None


def verify_principal_patron_key(provided: str | None) -> bool:
    expected = principal_patron_key()
    if not expected or not provided:
        return False
    return provided.strip() == expected


def clear_memory_store() -> None:
    """Test helper."""
    _MEM.clear()