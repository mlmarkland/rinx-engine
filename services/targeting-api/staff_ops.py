"""Persist ARM jobs, commit audit, and public map overlay state (PR-14 + PR-16)."""
from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any

import boto3

from aurora_features import aurora_config

DEFAULT_STAFF_SCHEMA = "staff_ops"
PUBLIC_OVERLAY_KEY = "public"
PUBLIC_BACKUP_KEY = "public_backup"
NUCLEAR_CLEAR_CONFIRM_PHRASE = "Delete All Public Input"
CAMPAIGN_MODE_PRIMARY_2028 = "campaign-1-primary-2028"


class StaffJobConflictError(Exception):
    """Raised when commit/review preconditions fail (maps to HTTP 409)."""


def staff_ops_enabled() -> bool:
    explicit = (os.environ.get("RINX_STAFF_OPS_SYNC") or "").strip().lower()
    if explicit in {"0", "false", "no", "off"}:
        return False
    if explicit in {"1", "true", "yes", "on"}:
        return True
    return bool(os.environ.get("RINX_DB_CLUSTER_ARN") or os.environ.get("RINX_DB_SECRET_ARN"))


def _rds_client(region: str):
    return boto3.client("rds-data", region_name=region)


def _utc_now_sql() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")


def _sql_literal(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + value.replace("'", "''") + "'"


def _sql_text_array(items: list[str] | None) -> str:
    if not items:
        return "ARRAY[]::text[]"
    inner = ",".join(_sql_literal(str(x)) for x in items)
    return f"ARRAY[{inner}]"


def _sql_int_array(items: list[int] | None) -> str:
    if not items:
        return "ARRAY[]::integer[]"
    return "ARRAY[" + ",".join(str(int(x)) for x in items) + "]"


def _sql_json(value: Any) -> str:
    if value is None:
        return "NULL"
    raw = json.dumps(value, separators=(",", ":"), default=str)
    return _sql_literal(raw) + "::jsonb"


def _parse_json_field(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (dict, list)):
        return value
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return None
    return None


def _parse_pg_array(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if not isinstance(value, str):
        return []
    raw = value.strip()
    if not raw:
        return []
    if raw.startswith("{") and raw.endswith("}"):
        inner = raw[1:-1].strip()
        if not inner:
            return []
        return [part.strip().strip('"') for part in inner.split(",") if part.strip()]
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def _field_value(field: dict[str, Any]) -> Any:
    if not field:
        return None
    if field.get("isNull"):
        return None
    if "arrayValue" in field:
        array_value = field["arrayValue"] or {}
        if array_value.get("isNull"):
            return None
        if "stringValues" in array_value:
            return list(array_value.get("stringValues") or [])
        if "longValues" in array_value:
            return [int(v) for v in (array_value.get("longValues") or [])]
        if "doubleValues" in array_value:
            return [float(v) for v in (array_value.get("doubleValues") or [])]
        if "booleanValues" in array_value:
            return list(array_value.get("booleanValues") or [])
        return [_field_value(item) for item in (array_value.get("arrayValues") or [])]
    for key in ("stringValue", "longValue", "doubleValue", "booleanValue"):
        if key in field:
            return field[key]
    return None


def execute_sql(sql: str) -> None:
    query_sql(sql)


def _statement_timeout_sec() -> int:
    raw = (os.environ.get("RINX_SQL_STATEMENT_TIMEOUT_SEC") or "120").strip()
    try:
        return max(5, min(int(raw), 300))
    except ValueError:
        return 120


def _apply_sql_timeout(sql: str, *, timeout_sec: int) -> str:
    """RDS Data API has no statementTimeout param — set per-statement via PostgreSQL."""
    import re

    stripped = sql.strip().rstrip(";")
    timeout_cte = (
        f"_rinx_timeout AS (SELECT set_config('statement_timeout', '{int(timeout_sec)}s', true) AS _)"
    )
    if re.match(r"^WITH\s", stripped, re.IGNORECASE):
        return re.sub(r"^WITH\s", f"WITH {timeout_cte}, ", stripped, count=1, flags=re.IGNORECASE)
    return f"WITH {timeout_cte}\n{stripped}"


def query_sql(sql: str, *, statement_timeout_sec: int | None = None) -> list[dict[str, Any]]:
    cfg = aurora_config()
    client = _rds_client(cfg["region"])
    timeout = statement_timeout_sec if statement_timeout_sec is not None else _statement_timeout_sec()
    sql = _apply_sql_timeout(sql, timeout_sec=timeout)
    response = client.execute_statement(
        resourceArn=cfg["cluster_arn"],
        secretArn=cfg["secret_arn"],
        database=cfg["database"],
        sql=sql,
        includeResultMetadata=True,
    )
    columns = [col.get("name") or f"col_{i}" for i, col in enumerate(response.get("columnMetadata") or [])]
    rows: list[dict[str, Any]] = []
    for record in response.get("records") or []:
        values = [_field_value(cell) for cell in record]
        rows.append(dict(zip(columns, values)))
    return rows


def upsert_targeting_job(job: dict[str, Any]) -> None:
    if not staff_ops_enabled():
        return

    job_id = str(job.get("jobId") or job.get("job_id") or "").strip()
    if not job_id:
        return

    status = str(job.get("status") or "complete")
    if status == "complete":
        status = "pending_review"
    elif status not in {"running", "failed", "pending_review", "committed", "rejected"}:
        status = "pending_review"

    summary = job.get("summary") or {}
    segments = job.get("segments")
    segment_count = summary.get("segmentCount")
    if segment_count is None and segments:
        segment_count = len(segments)
    voter_count = summary.get("totalVoters")

    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs (
      job_id, status, feature_source, feature_set,
      strike_list, preset, districts,
      segment_count, voter_count,
      summary_json, segments_json, error_message,
      created_at, completed_at, review_status
    ) VALUES (
      {_sql_literal(job_id)},
      {_sql_literal(status)},
      {_sql_literal(job.get("featureSource"))},
      {_sql_literal(job.get("featureSet"))},
      {_sql_int_array(job.get("strikeList") or [])},
      {_sql_literal(job.get("preset"))},
      {_sql_text_array(job.get("districts") or [])},
      {segment_count if segment_count is not None else "NULL"},
      {voter_count if voter_count is not None else "NULL"},
      {_sql_json(summary)},
      {_sql_json(segments)},
      {_sql_literal(job.get("error"))},
      COALESCE({_sql_literal(job.get("createdAt"))}::timestamptz, now()),
      {_sql_literal(job.get("completedAt"))}::timestamptz,
      'unreviewed'
    )
    ON CONFLICT (job_id) DO UPDATE SET
      status = EXCLUDED.status,
      feature_source = EXCLUDED.feature_source,
      feature_set = EXCLUDED.feature_set,
      strike_list = EXCLUDED.strike_list,
      preset = EXCLUDED.preset,
      districts = EXCLUDED.districts,
      segment_count = EXCLUDED.segment_count,
      voter_count = EXCLUDED.voter_count,
      summary_json = EXCLUDED.summary_json,
      segments_json = EXCLUDED.segments_json,
      error_message = EXCLUDED.error_message,
      completed_at = COALESCE(EXCLUDED.completed_at, staff_ops.rinx_targeting_jobs.completed_at)
    """
    execute_sql(sql)
    if status == "pending_review":
        try:
            record_merge_signal(job_id=job_id, job=job)
        except Exception:
            pass


def merge_by_district_from_job_rows(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Merge segment overlays from multiple committed ARM jobs (highest priority per CD wins)."""
    all_segments: list[dict[str, Any]] = []
    for row in rows:
        all_segments.extend(_parse_json_field(row.get("segments_json")) or [])
    return build_by_district_from_segments(all_segments)


def build_by_district_from_segments(segments: list[dict[str, Any]] | None) -> dict[str, dict[str, Any]]:
    """Aggregate segment rows into sparse per-CD overlay metadata for the Battle Map."""
    by_district: dict[str, dict[str, Any]] = {}
    for segment in segments or []:
        cd_id = str(segment.get("cdId") or "").strip()
        if not cd_id:
            continue
        score = float(segment.get("priorityScore") or 0)
        linked = segment.get("linkedCandidates") or []
        faction = "incumbent" if linked else "challenger"
        prev = by_district.get(cd_id)
        if not prev or score > float(prev.get("priorityScore") or 0):
            by_district[cd_id] = {
                "topSegmentLabel": segment.get("label"),
                "voterCount": segment.get("voterCount"),
                "hitRating": segment.get("hitRating"),
                "priorityScore": score,
                "segmentCount": 1,
                "campaignFaction": faction,
            }
        else:
            prev["segmentCount"] = int(prev.get("segmentCount") or 1) + 1
    for cd_id in by_district:
        by_district[cd_id]["segmentCount"] = sum(
            1 for s in (segments or []) if str(s.get("cdId") or "") == cd_id
        )
    return by_district


def record_merge_signal(*, job_id: str, job: dict[str, Any], source: str = "donor_arm") -> None:
    """PR-16.5 hook — persist ARM completion for future reflexive crowd merge."""
    if not staff_ops_enabled():
        return
    summary = job.get("summary") or {}
    segments = job.get("segments") or []
    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_map_merge_signals (
      job_id, source, districts, segment_count, voter_count, signal_json
    ) VALUES (
      {_sql_literal(job_id)},
      {_sql_literal(source)},
      {_sql_text_array(job.get("districts") or [])},
      {summary.get("segmentCount") if summary.get("segmentCount") is not None else "NULL"},
      {summary.get("totalVoters") if summary.get("totalVoters") is not None else "NULL"},
      {_sql_json({
        "preset": job.get("preset"),
        "strikeList": job.get("strikeList") or [],
        "summary": summary,
      })}
    )
    """
    execute_sql(sql)


def insert_commit_audit(
    *,
    job_id: str,
    action: str,
    actor: str | None = None,
    districts: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    if not staff_ops_enabled():
        return

    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_commit_audit (
      job_id, action, actor, districts, metadata_json, created_at
    ) VALUES (
      {_sql_literal(job_id)},
      {_sql_literal(action)},
      {_sql_literal(actor)},
      {_sql_text_array(districts)},
      {_sql_json(metadata)},
      {_sql_literal(_utc_now_sql())}::timestamptz
    )
    """
    execute_sql(sql)

    if action == "commit":
        execute_sql(
            f"""
            UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
            SET status = 'committed'
            WHERE job_id = {_sql_literal(job_id)}
            """
        )


def mark_job_reviewed(
    job_id: str,
    *,
    reviewed_by: str,
    review_note: str | None = None,
    review_status: str = "reviewed",
) -> None:
    if not staff_ops_enabled():
        return

    if review_status not in {"reviewed", "rejected"}:
        raise ValueError("review_status must be reviewed or rejected")

    sql = f"""
    UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
    SET
      review_status = {_sql_literal(review_status)},
      reviewed_by = {_sql_literal(reviewed_by)},
      review_note = {_sql_literal(review_note)},
      reviewed_at = {_sql_literal(_utc_now_sql())}::timestamptz,
      status = CASE
        WHEN {_sql_literal(review_status)} = 'rejected' THEN 'rejected'
        ELSE status
      END
    WHERE job_id = {_sql_literal(job_id)}
    """
    execute_sql(sql)


def insert_segment_export(
    *,
    export_id: str,
    filter_json: dict[str, Any],
    requested_by: str,
    max_rows: int,
    column_set: str = "walk_list",
    preview_count: int | None = None,
    status: str = "pending",
    definition_id: str | None = None,
) -> None:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports (
      export_id, definition_id, filter_json, status,
      preview_count, max_rows, column_set, requested_by, created_at
    ) VALUES (
      {_sql_literal(export_id)},
      {_sql_literal(definition_id)}::uuid,
      {_sql_json(filter_json)},
      {_sql_literal(status)},
      {preview_count if preview_count is not None else "NULL"},
      {int(max_rows)},
      {_sql_literal(column_set)},
      {_sql_literal(requested_by)},
      now()
    )
    """
    execute_sql(sql)


def complete_segment_export(
    *,
    export_id: str,
    status: str,
    row_count: int | None,
    s3_bucket: str | None,
    s3_key: str | None,
    expires_at: str | None,
    error_message: str | None,
) -> None:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    sql = f"""
    UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports
    SET
      status = {_sql_literal(status)},
      row_count = {row_count if row_count is not None else "NULL"},
      s3_bucket = {_sql_literal(s3_bucket)},
      s3_key = {_sql_literal(s3_key)},
      expires_at = {_sql_literal(expires_at)}::timestamptz,
      error_message = {_sql_literal(error_message)},
      completed_at = now()
    WHERE export_id = {_sql_literal(export_id)}::uuid
    """
    execute_sql(sql)


def get_targeting_job(job_id: str) -> dict[str, Any] | None:
    if not staff_ops_enabled():
        return None
    job_id = str(job_id or "").strip()
    if not job_id:
        return None
    rows = query_sql(
        f"""
        SELECT job_id, status, strike_list, preset, districts,
               segment_count, voter_count, summary_json, segments_json, error_message
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
        WHERE job_id = {_sql_literal(job_id)}
        LIMIT 1
        """
    )
    if not rows:
        return None
    row = rows[0]
    summary = row.get("summary_json")
    segments = row.get("segments_json")
    if isinstance(summary, str):
        summary = json.loads(summary)
    if isinstance(segments, str):
        segments = json.loads(segments)
    districts = _parse_pg_array(row.get("districts"))
    strike_list = _parse_pg_array(row.get("strike_list"))
    try:
        strike_list = [int(x) for x in strike_list]
    except (TypeError, ValueError):
        strike_list = []
    status = str(row.get("status") or "complete")
    if status == "pending_review":
        status = "complete"
    elif status == "running":
        status = "running"
    return {
        "jobId": row.get("job_id"),
        "status": status,
        "strikeList": strike_list or [],
        "preset": row.get("preset"),
        "districts": districts or [],
        "summary": summary or {},
        "segments": segments or [],
        "error": row.get("error_message"),
    }


def _job_summary_row(row: dict[str, Any]) -> dict[str, Any]:
    districts = _parse_pg_array(row.get("districts"))
    strike_list = _parse_pg_array(row.get("strike_list"))
    try:
        strike_list = [int(x) for x in strike_list]
    except (TypeError, ValueError):
        strike_list = []
    summary = _parse_json_field(row.get("summary_json")) or {}
    return {
        "jobId": row.get("job_id"),
        "status": row.get("status"),
        "reviewStatus": row.get("review_status"),
        "reviewedBy": row.get("reviewed_by"),
        "reviewedAt": row.get("reviewed_at"),
        "reviewNote": row.get("review_note"),
        "preset": row.get("preset"),
        "featureSource": row.get("feature_source"),
        "strikeList": strike_list,
        "districts": districts,
        "segmentCount": row.get("segment_count") or summary.get("segmentCount"),
        "voterCount": row.get("voter_count") or summary.get("totalVoters"),
        "summary": summary,
        "error": row.get("error_message"),
        "createdAt": row.get("created_at"),
        "completedAt": row.get("completed_at"),
    }


def list_staff_jobs(
    *,
    status: str | None = None,
    review_status: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    clauses: list[str] = []
    if status:
        clauses.append(f"status = {_sql_literal(status)}")
    if review_status:
        clauses.append(f"review_status = {_sql_literal(review_status)}")
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    limit = max(1, min(int(limit), 200))
    offset = max(0, int(offset))

    rows = query_sql(
        f"""
        SELECT job_id, status, review_status, reviewed_by, reviewed_at, review_note,
               preset, feature_source, strike_list, districts,
               segment_count, voter_count, summary_json, error_message,
               created_at, completed_at
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
        {where}
        ORDER BY
          CASE
            WHEN review_status = 'unreviewed' AND status = 'pending_review'
              AND COALESCE(segment_count, 0) > 0 THEN 0
            WHEN review_status = 'reviewed' AND status = 'pending_review'
              AND COALESCE(segment_count, 0) > 0 THEN 1
            ELSE 2
          END,
          completed_at DESC NULLS LAST,
          created_at DESC
        LIMIT {limit} OFFSET {offset}
        """
    )
    return {
        "ok": True,
        "jobs": [_job_summary_row(row) for row in rows],
        "limit": limit,
        "offset": offset,
    }


def get_staff_job_detail(job_id: str, *, include_segments: bool = True) -> dict[str, Any] | None:
    if not staff_ops_enabled():
        return None
    job_id = str(job_id or "").strip()
    if not job_id:
        return None
    rows = query_sql(
        f"""
        SELECT job_id, status, review_status, reviewed_by, reviewed_at, review_note,
               preset, feature_source, feature_set, strike_list, districts,
               segment_count, voter_count, summary_json, segments_json, error_message,
               created_at, completed_at
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
        WHERE job_id = {_sql_literal(job_id)}
        LIMIT 1
        """
    )
    if not rows:
        return None
    row = rows[0]
    detail = _job_summary_row(row)
    detail["featureSet"] = row.get("feature_set")
    if include_segments:
        segments = _parse_json_field(row.get("segments_json")) or []
        detail["topSegments"] = sorted(
            segments,
            key=lambda s: float(s.get("priorityScore") or 0),
            reverse=True,
        )[:20]
        detail["segmentCount"] = detail.get("segmentCount") or len(segments)
    return {"ok": True, "job": detail}


def _get_job_for_commit(job_id: str) -> dict[str, Any] | None:
    rows = query_sql(
        f"""
        SELECT job_id, status, review_status, strike_list, preset, districts,
               segment_count, voter_count, summary_json, segments_json
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
        WHERE job_id = {_sql_literal(job_id)}
        LIMIT 1
        """
    )
    return rows[0] if rows else None


def _set_public_overlay(
    *,
    job_id: str | None,
    actor: str | None,
    metadata: dict[str, Any] | None = None,
    clear: bool = False,
) -> None:
    now = _utc_now_sql()
    if clear:
        sql = f"""
        UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_map_overlay_state
        SET
          active_job_id = NULL,
          committed_at = NULL,
          committed_by = NULL,
          cleared_at = {_sql_literal(now)}::timestamptz,
          metadata_json = {_sql_json(metadata)},
          updated_at = now()
        WHERE overlay_key = {_sql_literal(PUBLIC_OVERLAY_KEY)}
        """
    else:
        sql = f"""
        INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_map_overlay_state (
          overlay_key, active_job_id, campaign_mode, committed_at, committed_by,
          cleared_at, metadata_json, updated_at
        ) VALUES (
          {_sql_literal(PUBLIC_OVERLAY_KEY)},
          {_sql_literal(job_id)},
          {_sql_literal(CAMPAIGN_MODE_PRIMARY_2028)},
          {_sql_literal(now)}::timestamptz,
          {_sql_literal(actor)},
          NULL,
          {_sql_json(metadata)},
          now()
        )
        ON CONFLICT (overlay_key) DO UPDATE SET
          active_job_id = EXCLUDED.active_job_id,
          campaign_mode = EXCLUDED.campaign_mode,
          committed_at = EXCLUDED.committed_at,
          committed_by = EXCLUDED.committed_by,
          cleared_at = NULL,
          metadata_json = EXCLUDED.metadata_json,
          updated_at = now()
        """
    execute_sql(sql)


def commit_job_to_public_map(job_id: str, *, actor: str) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    job_id = str(job_id or "").strip()
    if not job_id:
        raise ValueError("job_id required")

    row = _get_job_for_commit(job_id)
    if not row:
        raise StaffJobConflictError("Job not found")

    review_status = str(row.get("review_status") or "unreviewed")
    status = str(row.get("status") or "")
    if review_status != "reviewed":
        raise StaffJobConflictError("Review required before commit")
    if status == "committed":
        raise StaffJobConflictError("Already committed")
    if status in {"running", "failed", "rejected"}:
        raise StaffJobConflictError(f"Job status {status} cannot be committed")

    districts = _parse_pg_array(row.get("districts"))
    segments = _parse_json_field(row.get("segments_json")) or []
    by_district = build_by_district_from_segments(segments)

    insert_commit_audit(
        job_id=job_id,
        action="commit",
        actor=actor,
        districts=districts,
        metadata={"districtCount": len(by_district), "source": "pr-16-commit"},
    )
    _set_public_overlay(
        job_id=job_id,
        actor=actor,
        metadata={
            "districtCount": len(by_district),
            "segmentCount": len(segments),
            "mergedJobIds": [job_id],
            "source": "pr-16-commit",
        },
    )
    return {
        "ok": True,
        "jobId": job_id,
        "status": "committed",
        "districtCount": len(by_district),
    }


def bulk_apply_job_reviews(
    decisions: list[dict[str, Any]],
    *,
    reviewed_by: str,
) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    if not reviewed_by.strip():
        raise ValueError("reviewed_by required")
    if not decisions:
        raise ValueError("decisions required")

    applied: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    for item in decisions:
        job_id = str(item.get("jobId") or item.get("job_id") or "").strip()
        review_status = str(item.get("reviewStatus") or item.get("review_status") or "").strip()
        if not job_id or review_status not in {"reviewed", "rejected"}:
            errors.append({"jobId": job_id or None, "error": "invalid decision"})
            continue
        try:
            mark_job_reviewed(
                job_id,
                reviewed_by=reviewed_by,
                review_note=item.get("reviewNote") or item.get("review_note"),
                review_status=review_status,
            )
            if review_status == "rejected":
                insert_commit_audit(
                    job_id=job_id,
                    action="reject",
                    actor=reviewed_by,
                    metadata={
                        "note": item.get("reviewNote") or item.get("review_note"),
                        "source": "pr-16-bulk-reject",
                    },
                )
            applied.append({"jobId": job_id, "reviewStatus": review_status})
        except Exception as exc:
            errors.append({"jobId": job_id, "error": str(exc)})

    return {"ok": True, "applied": applied, "errors": errors, "appliedCount": len(applied)}


def bulk_commit_jobs_to_public_map(
    job_ids: list[str],
    *,
    actor: str,
) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    actor = str(actor or "").strip()
    if not actor:
        raise ValueError("actor required")

    normalized = [str(j).strip() for j in job_ids if str(j).strip()]
    if not normalized:
        raise ValueError("job_ids required")

    rows: list[dict[str, Any]] = []
    for job_id in normalized:
        row = _get_job_for_commit(job_id)
        if not row:
            raise StaffJobConflictError(f"Job not found: {job_id}")
        review_status = str(row.get("review_status") or "unreviewed")
        status = str(row.get("status") or "")
        if review_status != "reviewed":
            raise StaffJobConflictError(f"Review required before commit: {job_id}")
        if status == "committed":
            raise StaffJobConflictError(f"Already committed: {job_id}")
        if status in {"running", "failed", "rejected"}:
            raise StaffJobConflictError(f"Job {job_id} status {status} cannot be committed")
        rows.append(row)

    by_district = merge_by_district_from_job_rows(rows)
    all_districts: list[str] = []
    all_strike: list[int] = []
    segment_count = 0
    for row in rows:
        districts = _parse_pg_array(row.get("districts"))
        all_districts.extend(districts)
        strike_list = _parse_pg_array(row.get("strike_list"))
        try:
            all_strike.extend(int(x) for x in strike_list)
        except (TypeError, ValueError):
            pass
        segment_count += len(_parse_json_field(row.get("segments_json")) or [])

    committed_ids: list[str] = []
    for row in rows:
        job_id = str(row.get("job_id"))
        districts = _parse_pg_array(row.get("districts"))
        insert_commit_audit(
            job_id=job_id,
            action="commit",
            actor=actor,
            districts=districts,
            metadata={"districtCount": len(by_district), "source": "pr-16-bulk-commit", "merged": True},
        )
        committed_ids.append(job_id)

    primary_job_id = committed_ids[-1]
    _set_public_overlay(
        job_id=primary_job_id,
        actor=actor,
        metadata={
            "districtCount": len(by_district),
            "segmentCount": segment_count,
            "mergedJobIds": committed_ids,
            "source": "pr-16-bulk-commit",
        },
    )
    return {
        "ok": True,
        "jobIds": committed_ids,
        "status": "committed",
        "districtCount": len(by_district),
        "merged": True,
    }


def clear_public_map_overlay(*, actor: str) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    overlay = _get_public_overlay_row()
    job_id = (overlay or {}).get("active_job_id")
    insert_commit_audit(
        job_id=str(job_id) if job_id else None,
        action="clear",
        actor=actor,
        districts=None,
        metadata={"source": "pr-16-clear"},
    )
    _set_public_overlay(job_id=None, actor=actor, metadata={"clearedBy": actor}, clear=True)
    return {"ok": True, "cleared": True}


def _get_overlay_row(overlay_key: str) -> dict[str, Any] | None:
    rows = query_sql(
        f"""
        SELECT overlay_key, active_job_id, campaign_mode, committed_at, committed_by,
               cleared_at, metadata_json, updated_at
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_map_overlay_state
        WHERE overlay_key = {_sql_literal(overlay_key)}
        LIMIT 1
        """
    )
    return rows[0] if rows else None


def _get_public_overlay_row() -> dict[str, Any] | None:
    return _get_overlay_row(PUBLIC_OVERLAY_KEY)


def _serialize_job_snapshot(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "jobId": row.get("job_id"),
        "status": row.get("status"),
        "reviewStatus": row.get("review_status"),
        "strikeList": _parse_pg_array(row.get("strike_list")),
        "preset": row.get("preset"),
        "districts": _parse_pg_array(row.get("districts")),
        "segmentCount": row.get("segment_count"),
        "voterCount": row.get("voter_count"),
        "summary": _parse_json_field(row.get("summary_json")),
        "segments": _parse_json_field(row.get("segments_json")) or [],
    }


def capture_public_input_snapshot() -> dict[str, Any] | None:
    """Capture live public overlay + committed job payloads for backup/restore."""
    overlay = _get_public_overlay_row()
    if not overlay:
        return None
    job_ids = _overlay_job_ids(overlay)
    if not job_ids and not overlay.get("active_job_id"):
        cleared_at = overlay.get("cleared_at")
        if cleared_at:
            return None
    rows = _load_committed_job_rows(job_ids) if job_ids else []
    if not job_ids and overlay.get("active_job_id"):
        row = _get_job_for_commit(str(overlay.get("active_job_id")))
        if row:
            rows = [row]
    return {
        "overlay": {
            "activeJobId": overlay.get("active_job_id"),
            "campaignMode": overlay.get("campaign_mode"),
            "committedAt": str(overlay.get("committed_at") or "") or None,
            "committedBy": overlay.get("committed_by"),
            "metadata": _parse_json_field(overlay.get("metadata_json")) or {},
        },
        "jobs": [_serialize_job_snapshot(row) for row in rows],
        "mergedJobIds": job_ids,
    }


def _save_public_input_backup(*, actor: str, snapshot: dict[str, Any]) -> None:
    now = _utc_now_sql()
    overlay = snapshot.get("overlay") or {}
    metadata = {
        "backupOf": PUBLIC_OVERLAY_KEY,
        "backedUpAt": now,
        "backedUpBy": actor,
        "snapshot": snapshot,
    }
    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_map_overlay_state (
      overlay_key, active_job_id, campaign_mode, committed_at, committed_by,
      cleared_at, metadata_json, updated_at
    ) VALUES (
      {_sql_literal(PUBLIC_BACKUP_KEY)},
      {_sql_literal(overlay.get("activeJobId"))},
      {_sql_literal(overlay.get("campaignMode") or CAMPAIGN_MODE_PRIMARY_2028)},
      {_sql_literal(overlay.get("committedAt") or now)}::timestamptz,
      {_sql_literal(overlay.get("committedBy") or actor)},
      NULL,
      {_sql_json(metadata)},
      now()
    )
    ON CONFLICT (overlay_key) DO UPDATE SET
      active_job_id = EXCLUDED.active_job_id,
      campaign_mode = EXCLUDED.campaign_mode,
      committed_at = EXCLUDED.committed_at,
      committed_by = EXCLUDED.committed_by,
      cleared_at = NULL,
      metadata_json = EXCLUDED.metadata_json,
      updated_at = now()
    """
    execute_sql(sql)


def get_public_input_status() -> dict[str, Any]:
    if not staff_ops_enabled():
        return {"ok": True, "hasActiveOverlay": False, "hasBackup": False}
    overlay = _get_public_overlay_row()
    backup = _get_overlay_row(PUBLIC_BACKUP_KEY)
    backup_meta = _parse_json_field((backup or {}).get("metadata_json")) or {}
    has_active = bool(
        overlay
        and not overlay.get("cleared_at")
        and (overlay.get("active_job_id") or _overlay_job_ids(overlay))
    )
    backed_up_at = backup_meta.get("backedUpAt")
    return {
        "ok": True,
        "hasActiveOverlay": has_active,
        "hasBackup": bool(backup_meta.get("snapshot")),
        "backedUpAt": str(backed_up_at) if backed_up_at else None,
        "backedUpBy": backup_meta.get("backedUpBy"),
        "backupJobCount": len((backup_meta.get("snapshot") or {}).get("jobs") or []),
        "confirmPhrase": NUCLEAR_CLEAR_CONFIRM_PHRASE,
    }


def clear_all_public_segments(*, actor: str, confirm_phrase: str) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    actor = str(actor or "").strip()
    if not actor:
        raise ValueError("actor required")
    if confirm_phrase.strip() != NUCLEAR_CLEAR_CONFIRM_PHRASE:
        raise ValueError(f'confirmPhrase must be exactly "{NUCLEAR_CLEAR_CONFIRM_PHRASE}"')

    snapshot = capture_public_input_snapshot()
    backed_up = False
    if snapshot and (snapshot.get("jobs") or snapshot.get("mergedJobIds")):
        _save_public_input_backup(actor=actor, snapshot=snapshot)
        backed_up = True

    overlay = _get_public_overlay_row()
    job_id = (overlay or {}).get("active_job_id")
    insert_commit_audit(
        job_id=str(job_id) if job_id else None,
        action="clear",
        actor=actor,
        districts=None,
        metadata={"source": "pr-16-clear-all", "backedUp": backed_up},
    )
    _set_public_overlay(
        job_id=None,
        actor=actor,
        metadata={"clearedBy": actor, "nuclear": True, "backedUp": backed_up},
        clear=True,
    )
    return {"ok": True, "cleared": True, "backedUp": backed_up}


def restore_public_input(*, actor: str) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    actor = str(actor or "").strip()
    if not actor:
        raise ValueError("actor required")

    backup = _get_overlay_row(PUBLIC_BACKUP_KEY)
    if not backup:
        raise StaffJobConflictError("No public input backup found")

    backup_meta = _parse_json_field(backup.get("metadata_json")) or {}
    snapshot = backup_meta.get("snapshot")
    if not snapshot:
        raise StaffJobConflictError("Backup snapshot is empty")

    overlay = snapshot.get("overlay") or {}
    active_job_id = overlay.get("activeJobId") or backup.get("active_job_id")
    committed_at = overlay.get("committedAt") or backup.get("committed_at")
    committed_by = overlay.get("committedBy") or backup.get("committed_by") or actor
    metadata = overlay.get("metadata") or {}
    metadata = {**metadata, "restoredBy": actor, "restoredAt": _utc_now_sql()}

    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_map_overlay_state (
      overlay_key, active_job_id, campaign_mode, committed_at, committed_by,
      cleared_at, metadata_json, updated_at
    ) VALUES (
      {_sql_literal(PUBLIC_OVERLAY_KEY)},
      {_sql_literal(str(active_job_id) if active_job_id else None)},
      {_sql_literal(overlay.get("campaignMode") or backup.get("campaign_mode") or CAMPAIGN_MODE_PRIMARY_2028)},
      {_sql_literal(str(committed_at) if committed_at else _utc_now_sql())}::timestamptz,
      {_sql_literal(str(committed_by) if committed_by else actor)},
      NULL,
      {_sql_json(metadata)},
      now()
    )
    ON CONFLICT (overlay_key) DO UPDATE SET
      active_job_id = EXCLUDED.active_job_id,
      campaign_mode = EXCLUDED.campaign_mode,
      committed_at = EXCLUDED.committed_at,
      committed_by = EXCLUDED.committed_by,
      cleared_at = NULL,
      metadata_json = EXCLUDED.metadata_json,
      updated_at = now()
    """
    execute_sql(sql)

    insert_commit_audit(
        job_id=str(active_job_id) if active_job_id else None,
        action="restore",
        actor=actor,
        districts=None,
        metadata={
            "source": "pr-16-restore",
            "mergedJobIds": snapshot.get("mergedJobIds"),
            "jobCount": len(snapshot.get("jobs") or []),
        },
    )
    return {
        "ok": True,
        "restored": True,
        "jobCount": len(snapshot.get("jobs") or []),
        "mergedJobIds": snapshot.get("mergedJobIds") or [],
    }


def _overlay_job_ids(overlay: dict[str, Any]) -> list[str]:
    metadata = _parse_json_field(overlay.get("metadata_json")) or {}
    merged = metadata.get("mergedJobIds")
    if isinstance(merged, list) and merged:
        return [str(x) for x in merged if str(x).strip()]
    active = overlay.get("active_job_id")
    return [str(active)] if active else []


def _load_committed_job_rows(job_ids: list[str]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for job_id in job_ids:
        row = _get_job_for_commit(job_id)
        if row and str(row.get("status") or "") == "committed":
            rows.append(row)
    return rows


def build_public_map_state_bundle() -> dict[str, Any]:
    """Read-only bundle for www Battle Map polling (clusterOverlay from committed job)."""
    overlay = _get_public_overlay_row()
    cluster_overlay = None
    committed_stamp = None

    if overlay and _overlay_job_ids(overlay):
        job_ids = _overlay_job_ids(overlay)
        rows = _load_committed_job_rows(job_ids)
        if rows:
            strike_list: list[int] = []
            districts: list[str] = []
            for row in rows:
                for d in _parse_pg_array(row.get("districts")):
                    if d not in districts:
                        districts.append(d)
                for s in _parse_pg_array(row.get("strike_list")):
                    try:
                        val = int(s)
                        if val not in strike_list:
                            strike_list.append(val)
                    except (TypeError, ValueError):
                        pass
            committed_at = overlay.get("committed_at")
            committed_stamp = str(committed_at) if committed_at else None
            cluster_overlay = {
                "activeJobId": str(overlay.get("active_job_id") or job_ids[-1]),
                "mergedJobIds": [str(r.get("job_id")) for r in rows],
                "committedAt": committed_stamp,
                "campaignMode": overlay.get("campaign_mode") or CAMPAIGN_MODE_PRIMARY_2028,
                "strikeList": strike_list,
                "districts": districts,
                "byDistrict": merge_by_district_from_job_rows(rows),
            }

    stamps = {"clusterOverlay": committed_stamp}
    version = hashlib.sha1(
        json.dumps(stamps, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).hexdigest()[:12]
    return {
        "ok": True,
        "version": version,
        "updated": datetime.now(timezone.utc).isoformat(),
        "stamps": stamps,
        "clusterOverlay": cluster_overlay,
    }


def count_jobs_awaiting_review() -> int:
    if not staff_ops_enabled():
        return 0
    rows = query_sql(
        f"""
        SELECT COUNT(*)::int AS n
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_targeting_jobs
        WHERE review_status = 'unreviewed'
          AND status = 'pending_review'
          AND COALESCE(segment_count, 0) > 0
        """
    )
    if not rows:
        return 0
    return int(rows[0].get("n") or 0)


def _definition_row_to_api(row: dict[str, Any]) -> dict[str, Any]:
    export_ids = _parse_pg_array(row.get("export_ids"))
    filter_json = _parse_json_field(row.get("filter_json")) or {}
    last_preview = row.get("last_preview_count")
    if last_preview is None:
        last_preview = row.get("last_row_count")
    return {
        "definitionId": str(row.get("definition_id")),
        "name": row.get("name"),
        "description": row.get("description"),
        "stateCode": row.get("state_code") or "NC",
        "filter": filter_json,
        "lastCount": int(last_preview) if last_preview is not None else None,
        "createdBy": row.get("created_by"),
        "createdAt": row.get("created_at"),
        "updatedAt": row.get("updated_at"),
        "exportIds": [str(x) for x in export_ids if x],
    }


def _definition_select_sql(*, extra_where: str = "", limit: int | None = None) -> str:
    limit_sql = f" LIMIT {int(limit)}" if limit else ""
    return f"""
    SELECT
      d.definition_id,
      d.name,
      d.description,
      d.state_code,
      d.filter_json,
      d.created_by,
      d.created_at,
      d.updated_at,
      d.last_preview_count,
      COALESCE(
        (SELECT array_agg(e.export_id::text ORDER BY e.created_at DESC)
         FROM {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports e
         WHERE e.definition_id = d.definition_id),
        ARRAY[]::text[]
      ) AS export_ids,
      (SELECT e.row_count
       FROM {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports e
       WHERE e.definition_id = d.definition_id
       ORDER BY e.created_at DESC
       LIMIT 1) AS last_row_count
    FROM {DEFAULT_STAFF_SCHEMA}.rinx_segment_definitions d
    WHERE d.archived_at IS NULL {extra_where}
    ORDER BY d.updated_at DESC
    {limit_sql}
    """


def list_segment_definitions(*, created_by: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
    if not staff_ops_enabled():
        return []
    extra = ""
    if created_by:
        extra = f" AND d.created_by = {_sql_literal(created_by.strip())}"
    rows = query_sql(_definition_select_sql(extra_where=extra, limit=limit))
    return [_definition_row_to_api(row) for row in rows]


def get_segment_definition(definition_id: str) -> dict[str, Any] | None:
    if not staff_ops_enabled():
        return None
    definition_id = str(definition_id or "").strip()
    if not definition_id:
        return None
    rows = query_sql(
        _definition_select_sql(extra_where=f" AND d.definition_id = {_sql_literal(definition_id)}::uuid", limit=1)
    )
    return _definition_row_to_api(rows[0]) if rows else None


def create_segment_definition(
    *,
    name: str,
    filter_json: dict[str, Any],
    created_by: str,
    state_code: str = "NC",
    description: str | None = None,
    last_preview_count: int | None = None,
) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    name = (name or "").strip()
    created_by = (created_by or "").strip()
    if not name:
        raise ValueError("name required")
    if not created_by:
        raise ValueError("created_by required")
    definition_id = str(uuid.uuid4())
    sql = f"""
    INSERT INTO {DEFAULT_STAFF_SCHEMA}.rinx_segment_definitions (
      definition_id, name, description, state_code, filter_json,
      created_by, last_preview_count, created_at, updated_at
    ) VALUES (
      {_sql_literal(definition_id)}::uuid,
      {_sql_literal(name)},
      {_sql_literal(description)},
      {_sql_literal((state_code or 'NC').upper()[:2])},
      {_sql_json(filter_json)},
      {_sql_literal(created_by)},
      {int(last_preview_count) if last_preview_count is not None else "NULL"},
      now(),
      now()
    )
    """
    execute_sql(sql)
    row = get_segment_definition(definition_id)
    if not row:
        raise RuntimeError("definition insert failed")
    return row


def update_segment_definition(
    definition_id: str,
    *,
    name: str | None = None,
    filter_json: dict[str, Any] | None = None,
    description: str | None = None,
    last_preview_count: int | None = None,
) -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    definition_id = str(definition_id or "").strip()
    if not definition_id:
        raise ValueError("definition_id required")
    existing = get_segment_definition(definition_id)
    if not existing:
        raise ValueError("definition not found")
    sets: list[str] = ["updated_at = now()"]
    if name is not None:
        name = name.strip()
        if not name:
            raise ValueError("name required")
        sets.append(f"name = {_sql_literal(name)}")
    if description is not None:
        sets.append(f"description = {_sql_literal(description)}")
    if filter_json is not None:
        sets.append(f"filter_json = {_sql_json(filter_json)}")
    if last_preview_count is not None:
        sets.append(f"last_preview_count = {int(last_preview_count)}")
    execute_sql(
        f"""
        UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_segment_definitions
        SET {", ".join(sets)}
        WHERE definition_id = {_sql_literal(definition_id)}::uuid
          AND archived_at IS NULL
        """
    )
    row = get_segment_definition(definition_id)
    if not row:
        raise ValueError("definition not found")
    return row


def archive_segment_definition(definition_id: str, *, actor: str = "staff-api") -> dict[str, Any]:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    definition_id = str(definition_id or "").strip()
    if not definition_id:
        raise ValueError("definition_id required")
    row = get_segment_definition(definition_id)
    if not row:
        return {"ok": True, "definitionId": definition_id, "deleted": False, "reason": "not_found"}
    export_ids = list(row.get("exportIds") or [])
    purged = 0
    for export_id in export_ids:
        try:
            delete_segment_export(export_id, actor=actor)
            purged += 1
        except Exception:
            pass
    execute_sql(
        f"""
        UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_segment_definitions
        SET archived_at = now(), updated_at = now()
        WHERE definition_id = {_sql_literal(definition_id)}::uuid
        """
    )
    return {
        "ok": True,
        "definitionId": definition_id,
        "deleted": True,
        "exportsPurged": purged,
        "actor": actor,
    }


def link_export_to_definition(export_id: str, definition_id: str) -> None:
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")
    export_id = str(export_id or "").strip()
    definition_id = str(definition_id or "").strip()
    if not export_id or not definition_id:
        raise ValueError("export_id and definition_id required")
    if not get_segment_definition(definition_id):
        raise ValueError("definition not found")
    if not get_segment_export(export_id):
        raise ValueError("export not found")
    execute_sql(
        f"""
        UPDATE {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports
        SET definition_id = {_sql_literal(definition_id)}::uuid
        WHERE export_id = {_sql_literal(export_id)}::uuid
        """
    )


def list_recent_segment_exports(*, limit: int = 30, requested_by: str | None = None) -> list[dict[str, Any]]:
    if not staff_ops_enabled():
        return []
    extra = ""
    if requested_by:
        extra = f" AND requested_by = {_sql_literal(requested_by.strip())}"
    rows = query_sql(
        f"""
        SELECT export_id, status, row_count, requested_by, created_at, filter_json
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports
        WHERE 1=1 {extra}
        ORDER BY created_at DESC
        LIMIT {int(limit)}
        """
    )
    out: list[dict[str, Any]] = []
    for row in rows:
        filter_json = _parse_json_field(row.get("filter_json")) or {}
        label = filter_json.get("pullLabel") or filter_json.get("label")
        out.append(
            {
                "exportId": str(row.get("export_id")),
                "label": label,
                "status": row.get("status"),
                "rowCount": row.get("row_count"),
                "createdAt": row.get("created_at"),
            }
        )
    return out


def get_segment_export(export_id: str) -> dict[str, Any] | None:
    if not staff_ops_enabled():
        return None
    rows = query_sql(
        f"""
        SELECT export_id, status, preview_count, row_count, max_rows, column_set,
               s3_bucket, s3_key, requested_by, error_message,
               created_at, completed_at, expires_at
        FROM {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports
        WHERE export_id = {_sql_literal(export_id)}::uuid
        LIMIT 1
        """
    )
    return rows[0] if rows else None


def delete_segment_export(export_id: str, *, actor: str = "staff-api") -> dict[str, Any]:
    """Remove walk-list CSV from S3 and export row. Does not touch voter_registration/history."""
    if not staff_ops_enabled():
        raise RuntimeError("staff_ops not configured")

    export_id = str(export_id or "").strip()
    if not export_id:
        raise ValueError("export_id required")

    row = get_segment_export(export_id)
    if not row:
        return {"ok": True, "exportId": export_id, "deleted": False, "reason": "not_found"}

    bucket = (row.get("s3_bucket") or "").strip()
    key = (row.get("s3_key") or "").strip()
    s3_deleted = False
    if bucket and key:
        import os

        import boto3

        region = os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", "us-east-1"))
        try:
            boto3.client("s3", region_name=region).delete_object(Bucket=bucket, Key=key)
            s3_deleted = True
        except Exception:
            s3_deleted = False

    execute_sql(
        f"""
        DELETE FROM {DEFAULT_STAFF_SCHEMA}.rinx_segment_exports
        WHERE export_id = {_sql_literal(export_id)}::uuid
        """
    )
    return {
        "ok": True,
        "exportId": export_id,
        "deleted": True,
        "s3Deleted": s3_deleted,
        "actor": actor,
    }