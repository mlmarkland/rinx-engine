# Postgres MCP — RINX read-only scope

Server: `rinx-postgres` · User: `nocodb_readonly` · Schema: `staff_ops`

## Allowed queries

- `staff_ops.rinx_targeting_jobs` (no `segments_json` dumps to user-facing output)
- `staff_ops.rinx_segment_exports`
- `staff_ops.v_ingest_latest`, `v_ingest_runs`, `v_commit_audit`
- `information_schema` / `pg_catalog` for schema discovery

## Forbidden

- Any table in `public.voter_registration`, `public.voter_history`
- `SELECT *` returning names, addresses, phones, or NCIDs
- `UPDATE` / `DELETE` / `INSERT` (readonly user; do not attempt)
- Exporting more than schema metadata to files the user did not request

## If MCP cannot connect

Aurora is VPC-private. Fallback: RDS Data API via existing `scripts/*.ps1` helpers after `aws login`.