"""PR-21b: Tier A geo presets + promote/dismiss Tier B suggestions."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from staff_ops import _sql_json, _sql_literal, _sql_text_array, execute_sql, query_sql


def list_geo_presets(state_code: str) -> list[dict[str, Any]]:
    rows = query_sql(
        f"""
        SELECT preset_id, state_code, name, counties, notes, curated_by, source,
               source_suggestion_id, promoted_at, updated_at
        FROM staff_ops.geo_presets
        WHERE state_code = {_sql_literal(state_code.strip().upper())}
        ORDER BY promoted_at DESC
        LIMIT 200
        """
    )
    return [_format_preset_row(r) for r in rows]


def _format_preset_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "presetId": row.get("preset_id"),
        "stateCode": row.get("state_code"),
        "name": row.get("name"),
        "counties": row.get("counties") or [],
        "notes": row.get("notes"),
        "curatedBy": row.get("curated_by"),
        "source": row.get("source"),
        "sourceSuggestionId": row.get("source_suggestion_id"),
        "promotedAt": row.get("promoted_at"),
        "updatedAt": row.get("updated_at"),
    }


def create_geo_preset(
    *,
    state_code: str,
    name: str,
    counties: list[str],
    curated_by: str,
    notes: str | None = None,
    source: str = "staff_curated",
    source_suggestion_id: str | None = None,
) -> dict[str, Any]:
    preset_id = f"geo_{uuid.uuid4().hex[:10]}"
    counties_norm = [c.strip().upper() for c in counties if c and str(c).strip()]
    if not counties_norm:
        raise ValueError("counties required")
    execute_sql(
        f"""
        INSERT INTO staff_ops.geo_presets (
          preset_id, state_code, name, counties, notes, curated_by, source, source_suggestion_id
        ) VALUES (
          {_sql_literal(preset_id)},
          {_sql_literal(state_code.strip().upper())},
          {_sql_literal(name.strip())},
          {_sql_text_array(counties_norm)},
          {_sql_literal(notes)},
          {_sql_literal(curated_by.strip())},
          {_sql_literal(source)},
          {_sql_literal(source_suggestion_id)}
        )
        """
    )
    rows = query_sql(
        f"SELECT * FROM staff_ops.geo_presets WHERE preset_id = {_sql_literal(preset_id)}"
    )
    return _format_preset_row(rows[0]) if rows else {"presetId": preset_id}


def get_suggestion(suggestion_id: str) -> dict[str, Any] | None:
    rows = query_sql(
        f"""
        SELECT suggestion_id, state_code, counties, county_fips, label, signals_json, status
        FROM staff_ops.coi_tier_b_suggestions
        WHERE suggestion_id = {_sql_literal(suggestion_id)}
        LIMIT 1
        """
    )
    if not rows:
        return None
    row = rows[0]
    signals = row.get("signals_json")
    if isinstance(signals, str):
        signals = json.loads(signals)
    return {
        "suggestionId": row.get("suggestion_id"),
        "stateCode": row.get("state_code"),
        "counties": row.get("counties") or [],
        "countyFips": row.get("county_fips") or [],
        "label": row.get("label"),
        "signals": signals or {},
        "status": row.get("status"),
    }


def promote_suggestion(
    suggestion_id: str,
    *,
    actor: str,
    name: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    suggestion = get_suggestion(suggestion_id)
    if not suggestion:
        raise ValueError("suggestion not found")
    if suggestion["status"] != "pending":
        raise ValueError(f"suggestion status is {suggestion['status']}")

    preset_name = name or suggestion["label"].replace("Suggested: ", "")[:120]
    preset = create_geo_preset(
        state_code=suggestion["stateCode"],
        name=preset_name,
        counties=suggestion["counties"],
        curated_by=actor,
        notes=notes,
        source="tier_b_promoted",
        source_suggestion_id=suggestion_id,
    )
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")
    execute_sql(
        f"""
        UPDATE staff_ops.coi_tier_b_suggestions
        SET status = 'promoted', reviewed_by = {_sql_literal(actor)}, reviewed_at = '{now}'
        WHERE suggestion_id = {_sql_literal(suggestion_id)}
        """
    )
    return {"ok": True, "preset": preset, "suggestionId": suggestion_id}


def dismiss_suggestion(suggestion_id: str, *, actor: str) -> dict[str, Any]:
    suggestion = get_suggestion(suggestion_id)
    if not suggestion:
        raise ValueError("suggestion not found")
    if suggestion["status"] != "pending":
        raise ValueError(f"suggestion status is {suggestion['status']}")
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")
    execute_sql(
        f"""
        UPDATE staff_ops.coi_tier_b_suggestions
        SET status = 'dismissed', reviewed_by = {_sql_literal(actor)}, reviewed_at = '{now}'
        WHERE suggestion_id = {_sql_literal(suggestion_id)}
        """
    )
    return {"ok": True, "suggestionId": suggestion_id, "status": "dismissed"}