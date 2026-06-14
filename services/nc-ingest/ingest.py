#!/usr/bin/env python3
"""PR-15: NC voter file ingest — S3 → Aurora via aws_s3.table_import_from_s3.

Trigger model (v1):
  - Does NOT pull from NC SoS / NCSBE automatically.
  - PAC staff (or automation you add later) uploads fresh files to S3.
  - This job loads S3 → Aurora when invoked (manual, scheduled, or --if-changed).

Uses staging-table swap so api.rinx.win keeps serving during import.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import boto3

from config import (
    COPY_OPTIONS,
    DEFAULT_BUCKET,
    DEFAULT_CLUSTER_ARN,
    DEFAULT_DATABASE,
    DEFAULT_REGION,
    DEFAULT_SECRET_ARN,
    DEFAULT_STATE,
    FILE_TYPES,
)

POLL_SECONDS = 5
STATEMENT_TIMEOUT_SECONDS = 7200


def _utc_now_sql() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")


def _sql_literal(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + value.replace("'", "''") + "'"


class AuroraClient:
    def __init__(
        self,
        *,
        cluster_arn: str,
        secret_arn: str,
        database: str,
        region: str,
    ) -> None:
        self.cluster_arn = cluster_arn
        self.secret_arn = secret_arn
        self.database = database
        self._client = boto3.client("rds-data", region_name=region)

    def execute(
        self,
        sql: str,
        *,
        transaction_id: str | None = None,
        continue_after_timeout: bool = False,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "resourceArn": self.cluster_arn,
            "secretArn": self.secret_arn,
            "database": self.database,
            "sql": sql,
            "includeResultMetadata": True,
        }
        if transaction_id:
            kwargs["transactionId"] = transaction_id
        if continue_after_timeout:
            kwargs["continueAfterTimeout"] = True
        return self._client.execute_statement(**kwargs)

    def begin_transaction(self) -> str:
        resp = self._client.begin_transaction(
            resourceArn=self.cluster_arn,
            secretArn=self.secret_arn,
            database=self.database,
        )
        return resp["transactionId"]

    def commit(self, transaction_id: str) -> None:
        self._client.commit_transaction(
            resourceArn=self.cluster_arn,
            secretArn=self.secret_arn,
            transactionId=transaction_id,
        )

    def rollback(self, transaction_id: str) -> None:
        self._client.rollback_transaction(
            resourceArn=self.cluster_arn,
            secretArn=self.secret_arn,
            transactionId=transaction_id,
        )

    def wait_for_statement(self, statement_id: str) -> dict[str, Any]:
        deadline = time.time() + STATEMENT_TIMEOUT_SECONDS
        while time.time() < deadline:
            resp = self._client.describe_statement(
                resourceArn=self.cluster_arn,
                secretArn=self.secret_arn,
                statementId=statement_id,
            )
            status = resp.get("status")
            if status == "FINISHED":
                return resp
            if status == "FAILED":
                raise RuntimeError(resp.get("error", "statement failed"))
            if status == "ABORTED":
                raise RuntimeError("statement aborted")
            time.sleep(POLL_SECONDS)
        raise TimeoutError(f"statement {statement_id} timed out after {STATEMENT_TIMEOUT_SECONDS}s")

    def execute_async(self, sql: str) -> dict[str, Any]:
        resp = self.execute(sql, continue_after_timeout=True)
        statement_id = resp.get("statementId")
        if not statement_id:
            return resp
        finished = self.wait_for_statement(statement_id)
        if finished.get("error"):
            raise RuntimeError(finished["error"])
        return finished

    def scalar(self, sql: str) -> Any:
        resp = self.execute(sql)
        records = resp.get("records") or []
        if not records or not records[0]:
            return None
        cell = records[0][0]
        if cell.get("isNull"):
            return None
        for key in ("stringValue", "longValue", "doubleValue", "booleanValue"):
            if key in cell:
                return cell[key]
        return None


def s3_head(bucket: str, key: str, region: str) -> dict[str, Any]:
    client = boto3.client("s3", region_name=region)
    return client.head_object(Bucket=bucket, Key=key)


def last_complete_run(db: AuroraClient, state_code: str, file_type: str) -> dict[str, Any] | None:
    sql = f"""
    SELECT run_id::text, source_etag, source_bytes, row_count, completed_at::text
    FROM rinx_ingest_runs
    WHERE state_code = {_sql_literal(state_code)}
      AND file_type = {_sql_literal(file_type)}
      AND status = 'complete'
    ORDER BY completed_at DESC NULLS LAST
    LIMIT 1
    """
    resp = db.execute(sql)
    records = resp.get("records") or []
    if not records:
        return None
    values = records[0]
    return {
        "run_id": values[0].get("stringValue"),
        "source_etag": values[1].get("stringValue") if not values[1].get("isNull") else None,
        "source_bytes": values[2].get("longValue") if not values[2].get("isNull") else None,
        "row_count": values[3].get("longValue") if not values[3].get("isNull") else None,
        "completed_at": values[4].get("stringValue") if not values[4].get("isNull") else None,
    }


def should_skip(
    *,
    if_changed: bool,
    force: bool,
    backfill: bool,
    dry_run: bool,
    s3_meta: dict[str, Any],
    last_run: dict[str, Any] | None,
    current_row_count: int | None,
    min_rows: int,
) -> tuple[bool, str]:
    if dry_run or force or backfill:
        return False, ""
    if not if_changed:
        return False, ""
    etag = s3_meta["ETag"]
    if last_run and last_run.get("source_etag") == etag:
        return True, f"unchanged S3 etag {etag}"
    if last_run and last_run.get("source_etag") is None and current_row_count and current_row_count >= min_rows:
        return True, (
            "DB already loaded (prior run without etag); "
            "use --force to reload or --backfill-metadata to record S3 etag"
        )
    return False, ""


def insert_run(
    db: AuroraClient,
    *,
    run_id: str,
    state_code: str,
    file_type: str,
    bucket: str,
    key: str,
    etag: str,
    size: int,
    status: str = "running",
) -> None:
    sql = f"""
    INSERT INTO rinx_ingest_runs (
      run_id, state_code, file_type, source_bucket, source_key,
      source_bytes, source_etag, status, started_at
    ) VALUES (
      {_sql_literal(run_id)}::uuid,
      {_sql_literal(state_code)},
      {_sql_literal(file_type)},
      {_sql_literal(bucket)},
      {_sql_literal(key)},
      {int(size)},
      {_sql_literal(etag)},
      {_sql_literal(status)},
      {_sql_literal(_utc_now_sql())}::timestamptz
    )
    """
    db.execute(sql)


def finish_run(
    db: AuroraClient,
    *,
    run_id: str,
    status: str,
    row_count: int | None = None,
    elections: list[str] | None = None,
    error_message: str | None = None,
) -> None:
    elections_sql = "NULL"
    if elections:
        literals = ", ".join(_sql_literal(e) for e in elections)
        elections_sql = f"ARRAY[{literals}]::text[]"
    sql = f"""
    UPDATE rinx_ingest_runs
    SET status = {_sql_literal(status)},
        row_count = {row_count if row_count is not None else 'NULL'},
        elections_covered = {elections_sql},
        error_message = {_sql_literal(error_message)},
        completed_at = {_sql_literal(_utc_now_sql())}::timestamptz
    WHERE run_id = {_sql_literal(run_id)}::uuid
    """
    db.execute(sql)


def backfill_metadata(
    db: AuroraClient,
    *,
    state_code: str,
    file_type: str,
    bucket: str,
    key: str,
    etag: str,
    size: int,
    row_count: int,
) -> None:
    run_id = str(uuid.uuid4())
    insert_run(
        db,
        run_id=run_id,
        state_code=state_code,
        file_type=file_type,
        bucket=bucket,
        key=key,
        etag=etag,
        size=size,
        status="running",
    )
    finish_run(db, run_id=run_id, status="complete", row_count=row_count)


def import_file(
    db: AuroraClient,
    *,
    state_code: str,
    file_type: str,
    bucket: str,
    region: str,
    dry_run: bool = False,
) -> dict[str, Any]:
    spec = FILE_TYPES[file_type]
    table = spec["table"]
    key = spec["s3_key"]
    min_rows = spec["min_rows"]
    staging = f"{table}_staging"

    meta = s3_head(bucket, key, region)
    etag = meta["ETag"]
    size = int(meta["ContentLength"])

    last_run = last_complete_run(db, state_code, file_type)
    current_rows = db.scalar(f"SELECT COUNT(*)::bigint FROM {table}")
    skip, reason = should_skip(
        if_changed=ARGS.if_changed,
        force=ARGS.force,
        backfill=ARGS.backfill_metadata,
        dry_run=dry_run,
        s3_meta=meta,
        last_run=last_run,
        current_row_count=int(current_rows) if current_rows is not None else None,
        min_rows=min_rows,
    )
    if skip:
        print(f"SKIP {file_type}: {reason}")
        return {"file_type": file_type, "status": "skipped", "reason": reason}

    print(f"{'DRY-RUN ' if dry_run else ''}INGEST {file_type}: s3://{bucket}/{key} ({size:,} bytes, etag={etag})")

    if ARGS.backfill_metadata:
        if dry_run:
            print(f"DRY-RUN would backfill metadata for {file_type} row_count={current_rows}")
            return {"file_type": file_type, "status": "dry_run_backfill"}
        backfill_metadata(
            db,
            state_code=state_code,
            file_type=file_type,
            bucket=bucket,
            key=key,
            etag=etag,
            size=size,
            row_count=int(current_rows or 0),
        )
        print(f"BACKFILL complete {file_type}: etag recorded, row_count={current_rows}")
        return {"file_type": file_type, "status": "backfill_complete", "row_count": current_rows}

    if dry_run:
        print(f"DRY-RUN OK: would import into {staging}, swap → {table}, min_rows={min_rows:,}")
        return {"file_type": file_type, "status": "dry_run_ok", "bytes": size, "etag": etag}

    run_id = str(uuid.uuid4())
    insert_run(
        db,
        run_id=run_id,
        state_code=state_code,
        file_type=file_type,
        bucket=bucket,
        key=key,
        etag=etag,
        size=size,
    )

    try:
        print(f"  create staging {staging}")
        db.execute(f"DROP TABLE IF EXISTS {staging}")
        db.execute_async(f"CREATE TABLE {staging} (LIKE {table} INCLUDING ALL)")

        import_sql = f"""
        SELECT aws_s3.table_import_from_s3(
          {_sql_literal(staging)},
          '',
          {_sql_literal(COPY_OPTIONS)},
          aws_commons.create_s3_uri({_sql_literal(bucket)}, {_sql_literal(key)}, {_sql_literal(region)})
        )
        """
        print(f"  S3 import into {staging} (may take several minutes)...")
        db.execute_async(import_sql)

        staged_rows = int(db.scalar(f"SELECT COUNT(*)::bigint FROM {staging}") or 0)
        print(f"  staged rows: {staged_rows:,}")
        if staged_rows < min_rows:
            raise RuntimeError(f"staged row count {staged_rows:,} below minimum {min_rows:,}")

        print(f"  swap {staging} → {table}")
        txn = db.begin_transaction()
        try:
            db.execute(f"DROP TABLE {table}", transaction_id=txn)
            db.execute(f"ALTER TABLE {staging} RENAME TO {table}", transaction_id=txn)
            db.commit(txn)
        except Exception:
            db.rollback(txn)
            db.execute(f"DROP TABLE IF EXISTS {staging}")
            raise

        elections: list[str] | None = None
        if file_type == "history":
            resp = db.execute(
                "SELECT DISTINCT election_desc FROM voter_history "
                "WHERE election_desc ILIKE '%PRIMARY%' OR election_desc ILIKE '%GENERAL%' "
                "ORDER BY 1 LIMIT 200"
            )
            elections = []
            for record in resp.get("records") or []:
                val = record[0].get("stringValue")
                if val:
                    elections.append(val)

        finish_run(db, run_id=run_id, status="complete", row_count=staged_rows, elections=elections)
        print(f"COMPLETE {file_type}: {staged_rows:,} rows loaded")
        return {"file_type": file_type, "status": "complete", "row_count": staged_rows}

    except Exception as exc:
        db.execute(f"DROP TABLE IF EXISTS {staging}")
        finish_run(db, run_id=run_id, status="failed", error_message=str(exc))
        raise


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="PR-15 NC voter ingest (S3 → Aurora)")
    parser.add_argument("--state", default=DEFAULT_STATE, help="State code (default NC)")
    parser.add_argument("--bucket", default=os.environ.get("RINX_DATA_BUCKET", DEFAULT_BUCKET))
    parser.add_argument("--region", default=os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", DEFAULT_REGION)))
    parser.add_argument("--file-type", choices=["registration", "history", "all"], default="all")
    parser.add_argument("--if-changed", action="store_true", default=True, help="Skip when S3 etag unchanged (default)")
    parser.add_argument("--no-if-changed", action="store_false", dest="if_changed", help="Always attempt ingest")
    parser.add_argument("--force", action="store_true", help="Reload even if etag unchanged")
    parser.add_argument("--dry-run", action="store_true", help="Validate only; no DB writes")
    parser.add_argument("--backfill-metadata", action="store_true", help="Record S3 etag/bytes without reloading")
    return parser.parse_args()


ARGS: argparse.Namespace


def main() -> int:
    global ARGS
    ARGS = parse_args()

    db = AuroraClient(
        cluster_arn=os.environ.get("RINX_DB_CLUSTER_ARN", DEFAULT_CLUSTER_ARN),
        secret_arn=os.environ.get("RINX_DB_SECRET_ARN", DEFAULT_SECRET_ARN),
        database=os.environ.get("RINX_DB_NAME", DEFAULT_DATABASE),
        region=ARGS.region,
    )

    types = ["registration", "history"] if ARGS.file_type == "all" else [ARGS.file_type]
    results = []
    for file_type in types:
        try:
            results.append(
                import_file(
                    db,
                    state_code=ARGS.state.upper(),
                    file_type=file_type,
                    bucket=ARGS.bucket,
                    region=ARGS.region,
                    dry_run=ARGS.dry_run,
                )
            )
        except Exception as exc:
            print(f"FAILED {file_type}: {exc}", file=sys.stderr)
            results.append({"file_type": file_type, "status": "failed", "error": str(exc)})

    print(json.dumps(results, indent=2))
    if any(r.get("status") == "failed" for r in results):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())