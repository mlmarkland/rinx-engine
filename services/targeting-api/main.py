"""RINX Strike Segment API — FastAPI worker (PR-2 + PR-14 staff ops + PR-20a segment engine)."""
from __future__ import annotations

import os
import re
import threading
import time
import uuid
from typing import Any

from fastapi import BackgroundTasks, Cookie, FastAPI, Header, HTTPException, Query, Response
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from anedot_webhook import STUB_MODE, stub_payload, webhook_secret_configured
from cluster import feature_backend, run_cluster_job
from rate_limit import OriginRateLimitMiddleware
from segment_engine import (
    build_meta,
    run_preview,
    run_pull,
    segment_engine_enabled,
)
from coi_tier_b import list_suggestions, persist_tier_b_run, run_tier_b
from geo_presets import (
    create_geo_preset,
    dismiss_suggestion,
    list_geo_presets,
    promote_suggestion,
)
from state_registry import BAND_SCHEMA_VERSION, FEATURE_SET, FILTER_VERSION
from cog_resolver import (
    activate_continuity,
    get_continuity_mode,
    load_gate_catalog,
    load_holder_registry,
    record_heartbeat,
    resolve_gate,
    satisfy_gate,
    standby_continuity,
    status_payload,
    widen_gate,
)
from cog_trace import build_trace_from_registry, load_latest_trace, publish_trace, verify_trace
from supporter_session import (
    COOKIE_NAME,
    can_arm,
    get_session,
    mark_verified,
    mint_session,
    patch_session,
    principal_patron_key,
    session_payload,
    supporter_sessions_enabled,
    touch_session,
    verify_principal_patron_key,
)
from staff_ops import (
    StaffJobConflictError,
    archive_segment_definition,
    build_public_map_state_bundle,
    bulk_apply_job_reviews,
    bulk_commit_jobs_to_public_map,
    clear_all_public_segments,
    clear_public_map_overlay,
    commit_job_to_public_map,
    count_jobs_awaiting_review,
    create_segment_definition,
    get_public_input_status,
    get_segment_definition,
    restore_public_input,
    delete_segment_export,
    get_segment_export,
    get_staff_job_detail,
    get_targeting_job,
    insert_commit_audit,
    link_export_to_definition,
    list_recent_segment_exports,
    list_segment_definitions,
    list_staff_jobs,
    mark_job_reviewed,
    staff_ops_enabled,
    update_segment_definition,
    upsert_targeting_job,
)

_DEFAULT_CORS = [
    "https://www.rinx.win",
    "https://ops.rinx.win",
    "http://localhost:3002",
    "http://127.0.0.1:3002",
]


def _cors_origins() -> list[str]:
    extra = (os.environ.get("RINX_CORS_ORIGINS") or "").strip()
    origins = list(_DEFAULT_CORS)
    if extra:
        origins.extend(x.strip() for x in extra.split(",") if x.strip())
    return origins


app = FastAPI(title="RINX Targeting API", version="1.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(OriginRateLimitMiddleware)

JOBS: dict[str, dict[str, Any]] = {}
PREVIEW_JOBS: dict[str, dict[str, Any]] = {}
PREVIEW_LOCK = threading.Lock()
PREVIEW_JOB_TTL_SEC = 600


class ArmPrecinctScope(BaseModel):
    county: str = Field(min_length=1, max_length=80)
    precinct: str = Field(min_length=1, max_length=40)


class ArmGeographyScope(BaseModel):
    state: str = Field(default="NC", min_length=2, max_length=2)
    counties: list[str] = Field(default_factory=list)
    precincts: list[ArmPrecinctScope] = Field(default_factory=list)


class ClusterOptions(BaseModel):
    kPerDistrict: int = Field(default=4, ge=1, le=8)
    minPrimaryPropensity: float | None = Field(default=None, ge=0, le=1)
    featureSource: str = "demo"


class SupporterPatchRequest(BaseModel):
    role: str | None = Field(default=None, pattern="^(operator|legacy)$")
    roleSource: str | None = Field(default=None, max_length=120)
    strikeList: list[int] | None = None
    cohortSeed: dict[str, Any] | None = None
    lastJobId: str | None = Field(default=None, max_length=64)


class SupporterVerifyRequest(BaseModel):
    amountUsd: float = Field(ge=0)
    recurring: bool = False
    source: str = Field(default="anedot_return", max_length=64)
    externalId: str | None = Field(default=None, max_length=128)


class StaffSupporterVerifyRequest(BaseModel):
    amountUsd: float = Field(default=47, ge=1)
    recurring: bool = True
    source: str = Field(default="staff_manual", max_length=64)
    role: str | None = Field(default="operator", pattern="^(operator|legacy)$")


class ClusterRunRequest(BaseModel):
    strikeList: list[int] = Field(default_factory=list)
    supporterSessionId: str | None = Field(default=None, max_length=64)
    preset: str = Field(default="balanced", pattern="^(balanced|hardline|turnout)$")
    districts: list[str] = Field(default_factory=list)
    geography: ArmGeographyScope | None = None
    linkedByDistrict: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)
    options: ClusterOptions = Field(default_factory=ClusterOptions)


class StaffJobSyncRequest(BaseModel):
    job: dict[str, Any]
    commitAction: str | None = Field(default=None, pattern="^(commit|clear|reject)$")
    actor: str | None = None


class StaffReviewRequest(BaseModel):
    reviewedBy: str = Field(min_length=1, max_length=120)
    reviewNote: str | None = Field(default=None, max_length=2000)
    reviewStatus: str = Field(default="reviewed", pattern="^(reviewed|rejected)$")


class StaffCommitRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)


class BulkReviewDecision(BaseModel):
    jobId: str = Field(min_length=1, max_length=64)
    reviewStatus: str = Field(pattern="^(reviewed|rejected)$")
    reviewNote: str | None = Field(default=None, max_length=2000)


class BulkReviewRequest(BaseModel):
    reviewedBy: str = Field(min_length=1, max_length=120)
    decisions: list[BulkReviewDecision] = Field(min_length=1)


class BulkCommitRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)
    jobIds: list[str] = Field(min_length=1)


class ClearAllPublicInputRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)
    confirmPhrase: str = Field(min_length=1, max_length=120)


class RestorePublicInputRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)


class CoiTierBRunRequest(BaseModel):
    stateCode: str = Field(default="NC", min_length=2, max_length=2)
    persist: bool = True


class GeoPresetCreateRequest(BaseModel):
    stateCode: str = Field(default="NC", min_length=2, max_length=2)
    name: str = Field(min_length=1, max_length=120)
    counties: list[str] = Field(min_length=1)
    curatedBy: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)


class CoiPromoteRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)
    name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)


class CoiDismissRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)


class SegmentFilterRequest(BaseModel):
    filter: dict[str, Any]
    requestedBy: str | None = Field(default=None, max_length=120)
    label: str | None = Field(default=None, max_length=200)
    definitionId: str | None = Field(default=None, max_length=64)
    role: str = Field(default="studio", pattern="^(studio|analyst)$")


class SegmentDefinitionCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    filter: dict[str, Any]
    createdBy: str = Field(min_length=1, max_length=120)
    stateCode: str = Field(default="NC", min_length=2, max_length=2)
    description: str | None = Field(default=None, max_length=2000)
    lastCount: int | None = Field(default=None, ge=0)
    exportId: str | None = Field(default=None, max_length=64)


class SegmentDefinitionUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    filter: dict[str, Any] | None = None
    description: str | None = Field(default=None, max_length=2000)
    lastCount: int | None = Field(default=None, ge=0)
    exportId: str | None = Field(default=None, max_length=64)


class CogActivateRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=1, max_length=500)


class CogActorRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=120)


class CogResolveRequest(BaseModel):
    gateId: str = Field(min_length=1, max_length=64)
    attemptId: str | None = Field(default=None, max_length=64)
    widenLevel: int = Field(default=0, ge=0, le=8)


class CogSatisfyRequest(BaseModel):
    gateId: str = Field(min_length=1, max_length=64)
    attemptId: str = Field(min_length=1, max_length=64)
    holderId: str = Field(min_length=1, max_length=64)
    actor: str = Field(min_length=1, max_length=120)


class CogWidenRequest(BaseModel):
    gateId: str = Field(min_length=1, max_length=64)
    attemptId: str = Field(min_length=1, max_length=64)


def require_staff_key(x_rinx_staff_key: str | None = Header(default=None)) -> None:
    expected = (os.environ.get("RINX_STAFF_API_KEY") or "").strip()
    env = (os.environ.get("RINX_ENV") or "").strip().lower()
    auth_optional = (os.environ.get("RINX_STAFF_AUTH_OPTIONAL") or "").strip() == "1"
    is_dev = env in {"dev", "local"} or auth_optional

    if not expected:
        if is_dev:
            return
        raise HTTPException(503, "Staff API not configured — set RINX_STAFF_API_KEY")
    if x_rinx_staff_key != expected:
        raise HTTPException(401, "Unauthorized")


def require_continuity_active(
    x_rinx_continuity_mode: str | None = Header(default=None, alias="X-RINX-Continuity-Mode"),
) -> None:
    header = (x_rinx_continuity_mode or "").strip().lower()
    mode = get_continuity_mode()
    if header != "active" and mode != "active":
        raise HTTPException(400, "Continuity mode must be active (header or server state)")


def _require_segment_engine() -> None:
    if not segment_engine_enabled():
        raise HTTPException(503, "Segment engine requires Aurora staff_ops configuration")


@app.get("/v1/health")
def health():
    return {
        "ok": True,
        "service": "rinx-targeting-api",
        "featureSource": feature_backend(),
        "staffOpsSync": staff_ops_enabled(),
        "supporterSessions": supporter_sessions_enabled(),
        "segmentEngine": segment_engine_enabled(),
        "segmentEngineVersion": FILTER_VERSION,
        "featureSet": FEATURE_SET,
        "anedotWebhook": STUB_MODE,
        "anedotWebhookSecretConfigured": webhook_secret_configured(),
    }


@app.head("/v1/ingest/anedot/webhook")
async def anedot_webhook_validation_head():
    """Anedot or load balancers may probe with HEAD."""
    return Response(status_code=200)


@app.get("/v1/ingest/anedot/webhook")
@app.post("/v1/ingest/anedot/webhook")
async def anedot_webhook_validation_stub():
    """Return 200 for Anedot dashboard URL validation. PR-17 adds signature verify + ingest."""
    return stub_payload()


@app.get("/v1/staff/health")
def staff_health():
    return {
        "ok": True,
        "staffOpsSync": staff_ops_enabled(),
        "supporterSessions": supporter_sessions_enabled(),
        "segmentEngine": segment_engine_enabled(),
        "segmentEngineVersion": FILTER_VERSION,
        "featureSet": FEATURE_SET,
        "bandSchemaVersion": BAND_SCHEMA_VERSION,
        "schema": "staff_ops",
    }


@app.get("/v1/staff/segments/meta")
def staff_segments_meta(x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        return {"ok": True, **build_meta()}
    except Exception as exc:
        raise HTTPException(500, f"meta failed: {exc}") from exc


@app.get("/v1/public/arm/meta")
def public_arm_meta():
    from arm_meta import build_arm_public_meta

    payload = {"ok": True, **build_arm_public_meta()}
    return JSONResponse(
        content=payload,
        headers={"Cache-Control": "public, max-age=86400"},
    )


def _supporter_cookie_kwargs() -> dict[str, Any]:
    return {
        "key": COOKIE_NAME,
        "path": "/",
        "httponly": True,
        "secure": True,
        "samesite": "lax",
        "max_age": 31536000,
    }


def _attach_supporter_cookie(response: Response, session_id: str) -> None:
    response.set_cookie(value=session_id, **_supporter_cookie_kwargs())


def _load_supporter_from_cookie(rinx_sid: str | None) -> dict[str, Any] | None:
    if not rinx_sid:
        return None
    row = get_session(rinx_sid)
    if row:
        touch_session(rinx_sid)
    return row


@app.post("/v1/public/supporter/session")
def supporter_mint_session(response: Response, rinx_sid: str | None = Cookie(default=None)):
    row = _load_supporter_from_cookie(rinx_sid)
    if not row:
        row = mint_session()
        _attach_supporter_cookie(response, row["session_id"])
    return session_payload(row)


@app.get("/v1/public/supporter/me")
def supporter_get_me(rinx_sid: str | None = Cookie(default=None)):
    row = _load_supporter_from_cookie(rinx_sid)
    if not row:
        raise HTTPException(401, "No valid supporter session")
    return session_payload(row)


@app.patch("/v1/public/supporter/me")
def supporter_patch_me(req: SupporterPatchRequest, rinx_sid: str | None = Cookie(default=None)):
    if not rinx_sid:
        raise HTTPException(401, "No valid supporter session")
    patch = req.model_dump(exclude_none=True)
    if not patch:
        row = get_session(rinx_sid)
        if not row:
            raise HTTPException(401, "No valid supporter session")
        return session_payload(row)
    try:
        row = patch_session(rinx_sid, patch)
    except LookupError:
        raise HTTPException(401, "No valid supporter session") from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return session_payload(row)


@app.post("/v1/public/supporter/verify")
def supporter_verify(req: SupporterVerifyRequest, rinx_sid: str | None = Cookie(default=None)):
    if not rinx_sid:
        raise HTTPException(401, "No valid supporter session")
    try:
        row = mark_verified(
            rinx_sid,
            amount_usd=req.amountUsd,
            recurring=req.recurring,
            source=req.source,
            external_id=req.externalId,
        )
    except LookupError:
        raise HTTPException(401, "No valid supporter session") from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return session_payload(row)


@app.post("/v1/public/supporter/principal-verify")
def supporter_principal_verify(
    rinx_sid: str | None = Cookie(default=None),
    x_rinx_principal_patron_key: str | None = Header(default=None, alias="X-Rinx-Principal-Patron-Key"),
):
    if not principal_patron_key():
        raise HTTPException(503, "Principal patron bootstrap not configured")
    if not verify_principal_patron_key(x_rinx_principal_patron_key):
        raise HTTPException(401, "Invalid principal patron key")
    if not rinx_sid:
        raise HTTPException(401, "No valid supporter session")
    current = get_session(rinx_sid)
    if not current:
        raise HTTPException(401, "No valid supporter session")
    if current.get("role") == "unset":
        try:
            current = patch_session(rinx_sid, {"role": "operator", "roleSource": "principal_bootstrap"})
        except (LookupError, ValueError) as exc:
            raise HTTPException(400, str(exc)) from exc
    if not current.get("verified"):
        try:
            current = mark_verified(
                rinx_sid,
                amount_usd=47,
                recurring=True,
                source="principal_bootstrap",
            )
        except LookupError:
            raise HTTPException(401, "No valid supporter session") from None
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
    return session_payload(current)


@app.post("/v1/staff/supporter/sessions/{session_id}/verify")
def staff_supporter_verify(
    session_id: str,
    req: StaffSupporterVerifyRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    current = get_session(session_id)
    if not current:
        raise HTTPException(404, "Supporter session not found")
    if req.role and current.get("role") == "unset":
        try:
            current = patch_session(session_id, {"role": req.role, "roleSource": req.source})
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
    try:
        row = mark_verified(
            session_id,
            amount_usd=req.amountUsd,
            recurring=req.recurring,
            source=req.source,
        )
    except LookupError:
        raise HTTPException(404, "Supporter session not found") from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return session_payload(row)


def _preview_timeout_message() -> str:
    return (
        "Preview query exceeded the database time limit. The engine will retry automatically; "
        "if this persists, contact ops — heavy statewide filters are supported but may take several minutes."
    )


def _preview_error_response(exc: Exception) -> HTTPException:
    err = str(exc)
    if "StatementTimeoutException" in err or "statement timeout" in err.lower():
        return HTTPException(504, _preview_timeout_message())
    return HTTPException(500, f"preview failed: {exc}")


def _prune_preview_jobs() -> None:
    cutoff = time.time() - PREVIEW_JOB_TTL_SEC
    stale = [pid for pid, job in PREVIEW_JOBS.items() if float(job.get("startedAt") or 0) < cutoff]
    for pid in stale:
        PREVIEW_JOBS.pop(pid, None)


def _run_preview_job(preview_id: str, filter_doc: dict[str, Any], role: str) -> None:
    try:
        result = run_preview(filter_doc, role=role)
        with PREVIEW_LOCK:
            PREVIEW_JOBS[preview_id] = {"status": "complete", "result": result, "startedAt": time.time()}
    except Exception as exc:
        with PREVIEW_LOCK:
            PREVIEW_JOBS[preview_id] = {
                "status": "failed",
                "error": str(exc),
                "startedAt": time.time(),
            }


@app.post("/v1/staff/segments/preview")
def staff_segments_preview(
    req: SegmentFilterRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        return run_preview(req.filter, role=req.role)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise _preview_error_response(exc) from exc


@app.post("/v1/staff/segments/preview/async")
def staff_segments_preview_async(
    req: SegmentFilterRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    """Start preview in background — for ops.rinx.win proxy (30s CF limit). Poll status endpoint."""
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    preview_id = str(uuid.uuid4())
    started_at = time.time()
    with PREVIEW_LOCK:
        _prune_preview_jobs()
        PREVIEW_JOBS[preview_id] = {"status": "running", "startedAt": started_at}
    threading.Thread(
        target=_run_preview_job,
        args=(preview_id, req.filter, req.role),
        daemon=True,
    ).start()
    return {"ok": True, "previewId": preview_id, "status": "running"}


@app.get("/v1/staff/segments/preview/status/{preview_id}")
def staff_segments_preview_status(
    preview_id: str,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    with PREVIEW_LOCK:
        job = PREVIEW_JOBS.get(preview_id)
    if not job:
        raise HTTPException(404, "Preview not found or expired")
    status = job.get("status")
    if status == "running":
        return {"ok": True, "previewId": preview_id, "status": "running"}
    if status == "failed":
        err = str(job.get("error") or "preview failed")
        if "StatementTimeoutException" in err or "statement timeout" in err.lower():
            raise HTTPException(504, _preview_timeout_message())
        raise HTTPException(500, f"preview failed: {err}")
    result = job.get("result") or {}
    return {"ok": True, "previewId": preview_id, "status": "complete", **result}

@app.post("/v1/staff/segments/pull")
def staff_segments_pull(
    req: SegmentFilterRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    requested_by = (req.requestedBy or "staff-api").strip()
    definition_id = (req.definitionId or "").strip() or None
    if definition_id and not get_segment_definition(definition_id):
        raise HTTPException(404, "Segment definition not found")
    try:
        return run_pull(
            req.filter,
            requested_by=requested_by,
            role=req.role,
            label=req.label,
            definition_id=definition_id,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"pull failed: {exc}") from exc


@app.get("/v1/staff/segments/definitions")
def staff_segments_list_definitions(
    createdBy: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=100),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        definitions = list_segment_definitions(created_by=createdBy, limit=limit)
        return {"ok": True, "definitions": definitions}
    except Exception as exc:
        raise HTTPException(500, f"list definitions failed: {exc}") from exc


@app.post("/v1/staff/segments/definitions")
def staff_segments_create_definition(
    req: SegmentDefinitionCreateRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        definition = create_segment_definition(
            name=req.name,
            filter_json=req.filter,
            created_by=req.createdBy,
            state_code=req.stateCode,
            description=req.description,
            last_preview_count=req.lastCount,
        )
        if req.exportId:
            link_export_to_definition(req.exportId, definition["definitionId"])
            definition = get_segment_definition(definition["definitionId"]) or definition
        return {"ok": True, "definition": definition}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"create definition failed: {exc}") from exc


@app.get("/v1/staff/segments/definitions/{definition_id}")
def staff_segments_get_definition(
    definition_id: str,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    row = get_segment_definition(definition_id)
    if not row:
        raise HTTPException(404, "Definition not found")
    return {"ok": True, "definition": row}


@app.put("/v1/staff/segments/definitions/{definition_id}")
def staff_segments_update_definition(
    definition_id: str,
    req: SegmentDefinitionUpdateRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        definition = update_segment_definition(
            definition_id,
            name=req.name,
            filter_json=req.filter,
            description=req.description,
            last_preview_count=req.lastCount,
        )
        if req.exportId:
            link_export_to_definition(req.exportId, definition_id)
            definition = get_segment_definition(definition_id) or definition
        return {"ok": True, "definition": definition}
    except ValueError as exc:
        msg = str(exc)
        if "not found" in msg.lower():
            raise HTTPException(404, msg) from exc
        raise HTTPException(400, msg) from exc
    except Exception as exc:
        raise HTTPException(500, f"update definition failed: {exc}") from exc


@app.delete("/v1/staff/segments/definitions/{definition_id}")
def staff_segments_delete_definition(
    definition_id: str,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        return archive_segment_definition(definition_id, actor="staff-api")
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"delete definition failed: {exc}") from exc


@app.get("/v1/staff/segments/exports/recent")
def staff_segments_recent_exports(
    requestedBy: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=30, ge=1, le=100),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        exports = list_recent_segment_exports(limit=limit, requested_by=requestedBy)
        return {"ok": True, "exports": exports}
    except Exception as exc:
        raise HTTPException(500, f"list exports failed: {exc}") from exc


@app.delete("/v1/staff/segments/exports/{export_id}")
def staff_segments_delete_export(
    export_id: str,
    x_rinx_staff_key: str | None = Header(default=None),
):
    """Delete walk-list CSV (S3) and export metadata. Voter registration/history unchanged."""
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    try:
        return delete_segment_export(export_id, actor="staff-api")
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"delete failed: {exc}") from exc


@app.get("/v1/staff/segments/{export_id}")
def staff_segments_get_export(
    export_id: str,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    row = get_segment_export(export_id)
    if not row:
        raise HTTPException(404, "Export not found")
    return {
        "ok": True,
        "exportId": str(row.get("export_id")),
        "status": row.get("status"),
        "previewCount": row.get("preview_count"),
        "rowCount": row.get("row_count"),
        "maxRows": row.get("max_rows"),
        "columnSet": row.get("column_set"),
        "requestedBy": row.get("requested_by"),
        "s3Bucket": row.get("s3_bucket"),
        "s3Key": row.get("s3_key"),
        "errorMessage": row.get("error_message"),
        "createdAt": row.get("created_at"),
        "completedAt": row.get("completed_at"),
        "expiresAt": row.get("expires_at"),
    }


@app.get("/v1/staff/segments/{export_id}/rows")
def staff_segments_export_rows(
    export_id: str,
    limit: int = Query(default=200, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    _require_segment_engine()
    row = get_segment_export(export_id)
    if not row:
        raise HTTPException(404, "Export not found")
    if row.get("status") != "ready":
        raise HTTPException(409, f"Export status is {row.get('status')}")

    import boto3

    bucket = row.get("s3_bucket")
    key = row.get("s3_key")
    if not bucket or not key:
        raise HTTPException(500, "Export missing S3 location")

    region = os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", "us-east-1"))
    obj = boto3.client("s3", region_name=region).get_object(Bucket=bucket, Key=key)
    text = obj["Body"].read().decode("utf-8")
    lines = text.splitlines()
    if not lines:
        return {"ok": True, "rows": [], "limit": limit, "offset": offset, "total": 0}

    import csv
    from io import StringIO

    reader = csv.DictReader(StringIO("\n".join(lines)))
    all_rows = list(reader)
    page = all_rows[offset : offset + limit]
    return {
        "ok": True,
        "rows": page,
        "limit": limit,
        "offset": offset,
        "total": len(all_rows),
    }


@app.post("/v1/staff/jobs/sync")
def staff_sync_job(
    req: StaffJobSyncRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    job = req.job or {}
    if not job.get("jobId"):
        raise HTTPException(400, "job.jobId required")

    try:
        upsert_targeting_job(job)
        if req.commitAction:
            insert_commit_audit(
                job_id=str(job["jobId"]),
                action=req.commitAction,
                actor=req.actor,
                districts=job.get("districts"),
                metadata={"source": "staff-sync"},
            )
    except Exception as exc:
        raise HTTPException(500, f"staff sync failed: {exc}") from exc

    return {"ok": True, "jobId": job["jobId"], "synced": True}


@app.get("/v1/staff/jobs")
def staff_list_jobs(
    status: str | None = Query(default=None),
    review_status: str | None = Query(default=None, alias="reviewStatus"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return list_staff_jobs(
            status=status,
            review_status=review_status,
            limit=limit,
            offset=offset,
        )
    except Exception as exc:
        raise HTTPException(500, f"list jobs failed: {exc}") from exc


@app.get("/v1/staff/jobs/queue-summary")
def staff_jobs_queue_summary(x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    return JSONResponse(
        content={"ok": True, "awaitingReview": count_jobs_awaiting_review()},
        headers={"Cache-Control": "no-store"},
    )


@app.get("/v1/staff/jobs/{job_id}")
def staff_get_job(
    job_id: str,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    detail = get_staff_job_detail(job_id, include_segments=True)
    if not detail:
        raise HTTPException(404, "Job not found")
    return detail


@app.post("/v1/staff/jobs/bulk-review")
def staff_bulk_review_jobs(
    req: BulkReviewRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        decisions = [d.model_dump() for d in req.decisions]
        return bulk_apply_job_reviews(decisions, reviewed_by=req.reviewedBy)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"bulk review failed: {exc}") from exc


@app.post("/v1/staff/jobs/bulk-commit")
def staff_bulk_commit_jobs(
    req: BulkCommitRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return bulk_commit_jobs_to_public_map(req.jobIds, actor=req.actor)
    except StaffJobConflictError as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"bulk commit failed: {exc}") from exc


@app.post("/v1/staff/jobs/{job_id}/commit")
def staff_commit_job(
    job_id: str,
    req: StaffCommitRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return commit_job_to_public_map(job_id, actor=req.actor)
    except StaffJobConflictError as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"commit failed: {exc}") from exc


@app.post("/v1/staff/jobs/{job_id}/reject")
def staff_reject_job(
    job_id: str,
    req: StaffReviewRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    if req.reviewStatus != "rejected":
        raise HTTPException(400, "reject endpoint requires reviewStatus=rejected")
    try:
        mark_job_reviewed(
            job_id,
            reviewed_by=req.reviewedBy,
            review_note=req.reviewNote,
            review_status="rejected",
        )
        insert_commit_audit(
            job_id=job_id,
            action="reject",
            actor=req.reviewedBy,
            metadata={"note": req.reviewNote, "source": "pr-16-reject"},
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"reject failed: {exc}") from exc
    return {"ok": True, "jobId": job_id, "reviewStatus": "rejected"}


@app.delete("/v1/staff/map-overlay")
def staff_clear_map_overlay(
    actor: str = Query(..., min_length=1, max_length=120),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return clear_public_map_overlay(actor=actor)
    except Exception as exc:
        raise HTTPException(500, f"clear overlay failed: {exc}") from exc


@app.get("/v1/staff/public-input/status")
def staff_public_input_status(x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    try:
        return get_public_input_status()
    except Exception as exc:
        raise HTTPException(500, f"public input status failed: {exc}") from exc


@app.post("/v1/staff/public-input/clear-all")
def staff_clear_all_public_input(
    req: ClearAllPublicInputRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return clear_all_public_segments(actor=req.actor, confirm_phrase=req.confirmPhrase)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"clear all public input failed: {exc}") from exc


@app.post("/v1/staff/public-input/restore")
def staff_restore_public_input(
    req: RestorePublicInputRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return restore_public_input(actor=req.actor)
    except StaffJobConflictError as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"restore public input failed: {exc}") from exc


@app.get("/v1/public/map-state")
def public_map_state():
    """Unauthenticated read — committed cluster overlay only (no PII)."""
    try:
        return build_public_map_state_bundle()
    except Exception as exc:
        raise HTTPException(500, f"map-state failed: {exc}") from exc


@app.post("/v1/staff/coi/run-tier-b")
def staff_run_coi_tier_b(
    req: CoiTierBRunRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        report = run_tier_b(req.stateCode)
        payload: dict[str, Any] = {
            "ok": True,
            "stateCode": report.state_code,
            "runId": report.run_id,
            "edgeCount": report.edge_count,
            "suggestionCount": len(report.suggestions),
            "notes": report.notes,
            "suggestions": report.suggestions,
        }
        if req.persist:
            payload["persisted"] = persist_tier_b_run(report)
        return payload
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"tier-b run failed: {exc}") from exc


@app.get("/v1/staff/coi/suggestions")
def staff_list_coi_suggestions(
    state: str = Query(default="NC", min_length=2, max_length=2),
    status: str = Query(default="pending", pattern="^(pending|promoted|dismissed)$"),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        suggestions = list_suggestions(state, status=status)
        return {"ok": True, "stateCode": state.upper(), "status": status, "suggestions": suggestions}
    except Exception as exc:
        raise HTTPException(500, f"list suggestions failed: {exc}") from exc


@app.post("/v1/staff/coi/suggestions/{suggestion_id}/promote")
def staff_promote_coi_suggestion(
    suggestion_id: str,
    req: CoiPromoteRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return promote_suggestion(
            suggestion_id,
            actor=req.actor,
            name=req.name,
            notes=req.notes,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"promote suggestion failed: {exc}") from exc


@app.post("/v1/staff/coi/suggestions/{suggestion_id}/dismiss")
def staff_dismiss_coi_suggestion(
    suggestion_id: str,
    req: CoiDismissRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        return dismiss_suggestion(suggestion_id, actor=req.actor)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"dismiss suggestion failed: {exc}") from exc


@app.get("/v1/staff/geo-presets")
def staff_list_geo_presets(
    state: str = Query(default="NC", min_length=2, max_length=2),
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        presets = list_geo_presets(state)
        return {"ok": True, "stateCode": state.upper(), "presets": presets}
    except Exception as exc:
        raise HTTPException(500, f"list geo presets failed: {exc}") from exc


@app.post("/v1/staff/geo-presets")
def staff_create_geo_preset(
    req: GeoPresetCreateRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        preset = create_geo_preset(
            state_code=req.stateCode,
            name=req.name,
            counties=req.counties,
            curated_by=req.curatedBy,
            notes=req.notes,
        )
        return {"ok": True, "preset": preset}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"create geo preset failed: {exc}") from exc


@app.patch("/v1/staff/jobs/{job_id}/review")
def staff_review_job(
    job_id: str,
    req: StaffReviewRequest,
    x_rinx_staff_key: str | None = Header(default=None),
):
    require_staff_key(x_rinx_staff_key)
    try:
        mark_job_reviewed(
            job_id,
            reviewed_by=req.reviewedBy,
            review_note=req.reviewNote,
            review_status=req.reviewStatus,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"review update failed: {exc}") from exc
    return {"ok": True, "jobId": job_id, "reviewStatus": req.reviewStatus}


def _complete_cluster_job(job_id: str, payload: dict[str, Any]) -> None:
    """Run Aurora clustering in background — POST returns immediately for browser polling."""
    try:
        result = run_cluster_job(payload)
        job = {
            "jobId": job_id,
            "status": "complete",
            "strikeList": payload.get("strikeList") or [],
            "preset": payload.get("preset", "balanced"),
            "districts": payload.get("districts") or [],
            "geography": payload.get("geography"),
            **result,
        }
        JOBS[job_id] = job
        try:
            upsert_targeting_job(job)
        except Exception:
            pass
    except Exception as exc:
        failed = {
            "jobId": job_id,
            "status": "failed",
            "strikeList": payload.get("strikeList") or [],
            "preset": payload.get("preset", "balanced"),
            "districts": payload.get("districts") or [],
            "error": str(exc),
        }
        JOBS[job_id] = failed
        try:
            upsert_targeting_job(failed)
        except Exception:
            pass


@app.post("/v1/cluster/run", status_code=202)
def create_run(req: ClusterRunRequest, background_tasks: BackgroundTasks):
    if req.supporterSessionId:
        row = get_session(req.supporterSessionId)
        if row and not can_arm(row):
            raise HTTPException(
                403,
                "Live ARM requires operator role and patron verification (contribution >= $1).",
            )

    if not req.districts:
        raise HTTPException(400, "districts required")
    for cd in req.districts:
        if not re.match(r"^[A-Z]{2}-\d{2}$", cd):
            raise HTTPException(400, f"Invalid cdId: {cd}")

    geo_dict: dict[str, Any] | None = None
    if req.geography is not None:
        geo_dict = req.geography.model_dump()
        if not geo_dict.get("counties") and not geo_dict.get("precincts"):
            geo_dict = None
        else:
            from arm_geo import load_counties_by_cd, validate_arm_geography

            try:
                validate_arm_geography(
                    geo_dict,
                    req.districts,
                    counties_by_cd=load_counties_by_cd() or None,
                )
            except ValueError as exc:
                raise HTTPException(400, str(exc)) from exc

    job_id = f"clu_{uuid.uuid4().hex[:8]}"
    payload = req.model_dump()
    if geo_dict is None:
        payload.pop("geography", None)
    else:
        payload["geography"] = geo_dict
    running = {
        "jobId": job_id,
        "status": "running",
        "strikeList": req.strikeList,
        "preset": req.preset,
        "districts": req.districts,
    }
    JOBS[job_id] = running
    try:
        upsert_targeting_job(running)
    except Exception:
        pass
    background_tasks.add_task(_complete_cluster_job, job_id, payload)
    return {
        "jobId": job_id,
        "status": "running",
        "districts": req.districts,
        "estimatedMs": 35000,
    }


@app.get("/v1/cluster/run/{job_id}")
def get_run(job_id: str):
    job = JOBS.get(job_id)
    if job:
        return job
    persisted = get_targeting_job(job_id)
    if persisted:
        return persisted
    raise HTTPException(404, "Job not found")


@app.get("/v1/internal/cog/status")
def cog_status():
    return status_payload()


@app.get("/v1/internal/cog/gates")
def cog_gates():
    return load_gate_catalog()


@app.post("/v1/internal/cog/activate")
def cog_activate(req: CogActivateRequest, x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    return activate_continuity(req.actor, req.reason)


@app.post("/v1/internal/cog/standby")
def cog_standby(req: CogActorRequest, x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    return standby_continuity(req.actor)


@app.post("/v1/internal/cog/heartbeat")
def cog_heartbeat(req: CogActorRequest, x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    return record_heartbeat(req.actor)


@app.post("/v1/internal/cog/resolve")
def cog_resolve(
    req: CogResolveRequest,
    x_rinx_staff_key: str | None = Header(default=None),
    x_rinx_continuity_mode: str | None = Header(default=None, alias="X-RINX-Continuity-Mode"),
):
    require_staff_key(x_rinx_staff_key)
    require_continuity_active(x_rinx_continuity_mode)
    try:
        return resolve_gate(req.gateId, attempt_id=req.attemptId, widen_level=req.widenLevel)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/v1/internal/cog/widen")
def cog_widen(req: CogWidenRequest, x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    try:
        return widen_gate(req.gateId, req.attemptId)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/v1/internal/cog/satisfy")
def cog_satisfy(req: CogSatisfyRequest, x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    return satisfy_gate(req.gateId, req.attemptId, req.holderId, req.actor)


@app.post("/v1/internal/cog/trace/publish")
def cog_trace_publish(x_rinx_staff_key: str | None = Header(default=None)):
    require_staff_key(x_rinx_staff_key)
    registry = load_holder_registry()
    trace = build_trace_from_registry(registry)
    return publish_trace(trace)


@app.get("/v1/internal/cog/trace/verify")
def cog_trace_verify():
    trace = load_latest_trace()
    if not trace:
        return {"ok": False, "reason": "no_trace"}
    return {"ok": verify_trace(trace), "merkleRoot": trace.get("merkleRoot"), "publishedAt": trace.get("publishedAt")}