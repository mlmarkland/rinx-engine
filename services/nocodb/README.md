# nocoDB staff ops plane (PR-14)

Staff-facing UI at **https://staff.rinx.win** for ingest monitoring, ARM job review, and commit audit — without SSH or `admin.html` alone.

## Architecture

- **ECS Fargate** runs official `nocodb/nocodb` image
- **ALB** on `staff.rinx.win` — IP allowlist on security group (set `staff_allowed_cidrs`)
- **Aurora** `staff_ops` schema — populated by targeting-api on every ARM run
- **Secret** `rinx/nocodb-app` — Postgres `NC_DB` metadata user (CREATE on `public` for nocoDB tables)
- **Secret** `rinx/nocodb-readonly` — bounded staff bases (SELECT views; UPDATE review columns only)

## One-time setup

```powershell
# 1. Apply staff_ops schema + grants
pwsh C:\dev\rinx\scripts\run-staff-ops-migration.ps1

# 1b. Metadata DB user for nocoDB (required before ECS starts healthy)
pwsh C:\dev\rinx\scripts\provision-nocodb-app.ps1

# 2. Deploy nocoDB ECS (set your public IP CIDR)
pwsh C:\dev\rinx\scripts\deploy-nocodb-staff.ps1 -StaffCidr "YOUR.IP.ADDRESS/32"

# 3. Add ACM validation + staff CNAME in Cloudflare (script prints records)

# 4. Redeploy targeting-api (job sync on ARM)
pwsh C:\dev\rinx\scripts\codebuild-push-targeting-api.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1
```

## PR-14.1 — general staff setup (delegate this)

Infra is PR-14; **staff-ready UI is PR-14.1**. If you do not use spreadsheet-style admin tools, do not configure nocoDB yourself — hand off:

**[docs/PR-14.1-nocodb-staff-setup.md](../../docs/PR-14.1-nocodb-staff-setup.md)** (principal checklist in §4; click-by-click for junior in §3).

## nocoDB bases (after first login)

nocoDB stores UI metadata in **Aurora** via `NC_DB` (`rinx/nocodb-app`). After first login, add an **External database** connection using `rinx/nocodb-readonly` (SSL on; self-signed OK for RDS), then add bases:

| Screen name | Table / view | Staff use |
|-------------|--------------|-----------|
| NC file ingest (latest) | `staff_ops.v_ingest_latest` | Latest NC voter **file** load per type (~2 rows) — not ARM output |
| NC file ingest (history) | `staff_ops.v_ingest_runs` | All voter file ingest runs |
| Donor strike queue | `staff_ops.rinx_targeting_jobs` | Donor **ARM STRIKE** review — edit `review_status`, `reviewed_by`, `review_note` |
| Segment pull queue | `staff_ops.rinx_segment_exports` | Staff **segment pulls** from Segment Studio (`ops.rinx.win`) — read-only status board |
| Commit audit | `staff_ops.v_commit_audit` | Read-only commit history |

**nocoDB:** Postgres views are read-only in the UI. `status` (`pending_review`) is the API job state; staff HITL edits **`review_status`** (`unreviewed` → `reviewed`) on the **table**.

**Mark reviewed (validated):**

1. **nocoDB grid** on `rinx_targeting_jobs` — set field `review_status` type to **Single Select** (options: `unreviewed`, `reviewed`, `rejected`; disable custom values). Fill `reviewed_by` when changing to `reviewed`/`rejected`. DB trigger rejects invalid/arbitrary values and locks after first staff action.
2. **API (preferred for automation):** `PATCH https://api.rinx.win/v1/staff/jobs/{job_id}/review` with header `X-RINX-STAFF-KEY` and body `{"reviewedBy":"…","reviewStatus":"reviewed","reviewNote":"…"}`. Helper: `pwsh scripts/review-arm-job.ps1 -JobId clu_… -ReviewedBy "name"`.

Do **not** use free-text `review_status` on `v_arm_jobs` (view is read-only).

## Staff API key (backup review path)

```powershell
pwsh C:\dev\rinx\scripts\provision-staff-api-key.ps1   # one-time ECS + Secrets Manager
pwsh C:\dev\rinx\scripts\review-arm-job.ps1 -JobId clu_… -ReviewedBy "name"
```

Key lives in **`rinx/staff-api-key`** (JSON `apiKey`). `review-arm-job.ps1` reads it automatically when `RINX_STAFF_API_KEY` is unset.

## API sync (production)

`POST /v1/cluster/run` on `api.rinx.win` upserts `staff_ops.rinx_targeting_jobs` automatically when Aurora is configured.

Local Node bridge (`serve.mjs`) can sync commits via `POST /v1/staff/jobs/sync` with header `X-RINX-STAFF-KEY` (optional `RINX_STAFF_API_KEY` on API).

## Security

- Staff ALB: CIDR allowlist only (no public internet unless you add `0.0.0.0/0`)
- nocoDB login: first user becomes admin — use strong password
- DB user: SELECT on views; UPDATE only on review columns of `rinx_targeting_jobs`
- Do not expose staff URL through Cloudflare orange-proxy unless you add Cloudflare Access