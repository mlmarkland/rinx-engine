# RINX PAC — Architecture & Operations

| Field | Value |
|-------|-------|
| **Last updated** | 2026-06-14 (PR-20d shipped — server-side saved segments in Studio) |
| **Document version** | 1.10.0 |
| **AWS account** | `100002491542` (us-east-1) |
| **Last completed step** | **PR-20d** saved segment definitions in `staff_ops.rinx_segment_definitions` |
| **Current step** | **PR-16.5** — crowd overlay merge (principal lane) |
| **Rollback snapshot** | `infra/snapshots/pr-16-pre-deploy-2026-06-12T015516` |
| **Paused** | nocoDB staff UX → PR-14.2 (principal use cases TBD) |

**Quick status file:** [LATEST-STATUS.json](./LATEST-STATUS.json)  
**Future architecture:** [FUTURE-ARCHITECTURE.md](./FUTURE-ARCHITECTURE.md) — Anedot donor ingest, event plane, agent swarm  
**AWS mirror:** `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/`

---

## 1. System purpose

RINX PAC (`www.rinx.win`) is a donor-facing strike platform:

1. **Most Wanted** — curated RINO target list (JSON-driven, currently 26 entries incl. NC-03 Murphy, NC-11 Edwards).
2. **Strike list** — donor-selected targets (localStorage + verified donor gate).
3. **ARM STRIKE** — KMeans voter segmentation per congressional district.
4. **Battle map** — PVI-coded CD118 map + segment overlay.
5. **Ops export** — CSV / print brief for field ops.

**North star:** Top N = WHO · Strike list = YOUR WHO · Battle cards = COST · Map = WHERE · Simulator = SCALE · Targeting = AMMO.

---

## 2. High-level architecture

```mermaid
flowchart TB
  subgraph cloudflare [Cloudflare]
    WWW[www.rinx.win static]
    OPS[ops.rinx.win Segment Studio]
    DNS[DNS api.rinx.win]
  end

  subgraph browser [Donor browser]
    UI[index.html + main.js + targeting-engine.js]
  end

  subgraph aws_compute [AWS us-east-1 — staging in progress]
    ALB[ALB rinx-staging-api-alb — Phase B3]
    ECS[ECS Fargate rinx-targeting-api — Phase B3]
    ECR[ECR rinx-targeting-api — LIVE Phase B1]
  end

  subgraph aws_data [AWS data plane — LIVE]
    AURORA[(Aurora PostgreSQL rinx-voter-data-1)]
    S3NC[S3 rinx-s3-nc-vote-data-bucket-1]
    DATAAPI[RDS Data API]
  end

  UI --> WWW
  UI -->|POST /v1/cluster/run CORS| DNS
  DNS --> ALB
  ALB --> ECS
  ECS --> DATAAPI
  DATAAPI --> AURORA
  S3NC -->|raw NC voter files| AURORA
```

### 2.1 Production split (by design)

| Host | Role | Hosting |
|------|------|---------|
| `www.rinx.win` | Static site + client JS | Cloudflare Pages `rinx-win-main` (branch `main`) |
| `ops.rinx.win` | Segment Studio (staff) | Cloudflare Pages `rinx-ops-main` (branch **`production`**) |
| `api.rinx.win` | Python FastAPI targeting + segment engine | AWS ALB → ECS Fargate (`rinx-staging-targeting-api`) |
| `staff.rinx.win` | nocoDB workflow inbox | ECS Fargate (infra only — UX paused) |
| Aurora | NC voter registration + history | Existing cluster `rinx-voter-data-1` |
| S3 | Raw NC files + **ops docs** | `rinx-s3-nc-vote-data-bucket-1` |

**Important:** `www` does **not** run Node in production today. The browser calls `https://api.rinx.win` directly for live ARM STRIKE (meta tag `rinx-targeting-api`). Local dev uses `serve.mjs` as an optional bridge on `:3001`/`:3002`.

---

## 3. Request flows

### 3.1 ARM STRIKE (live path — PR-21a)

```
Browser (targeting-engine.js)
  → optional: GET /v1/public/arm/meta (or static data/nc-counties-by-cd.json)
  → donor narrows geography: counties + COUNTY|PRECINCT textarea (localStorage.rinxArmGeography)
  → client Q2: geo must include ≥1 county per strike-list CD (blocks before API)
  → build payload: strikeList, districts, linkedByDistrict, geography?, options:
      featureSource=aurora, minPrimaryPropensity=null (adaptive floor)
  → POST https://api.rinx.win/v1/cluster/run
  → FastAPI main.py → arm_geo.py (validate) → cluster.py → precinct_features.py
  → RDS Data API → voter_registration + voter_history (NC) at precinct grain
  → KMeans segments per district → JSON job with geography.counties, topPrecincts, hitRatingMode
  → UI renders segments, map overlay, explain panel, ops export (HitMode column)
```

**Health check:** `GET https://api.rinx.win/v1/health` → `{ ok: true, featureSource: "aurora" }`

**Abuse controls (PR-22c):** Cloudflare zone rate limit on `POST` cluster/run (www + api hosts, 3 req / 10s / IP on Free plan). Origin middleware (`rate_limit.py`): staff paths 30/min, cluster POST 10/5min. ALB `idle_timeout` **120s**. Donor client retries `429` with `Retry-After`. Provision: `pwsh scripts/provision-api-waf-rate-limits.ps1`.

**Public geo meta:** `GET https://api.rinx.win/v1/public/arm/meta` → `countiesByCd` (no auth, 24h cache)

**Demo fallback:** If API unreachable, client synthesizes demo segments (`DEMO MODE` badge). **No demo fallback** on geography validation errors (400) — toast only.

**Asset version:** `lazy-bundles.js` and `targeting-engine.js` must share the same `RINX_TARGETING_ENGINE_V` (currently `20260613-arm-geo-stress`); map boot must not fail if targeting engine load fails.

### 3.2 Local preview path

```
Browser → POST /api/targeting/run (serve.mjs :3001/:3002)
       → TARGETING_API_URL http://127.0.0.1:8000/v1/cluster/run
       → local Python venv OR future ECS
```

Set `RINX_FEATURE_SOURCE=aurora` on Python for real NC data locally.

### 3.3 Segment Studio (live path)

```
Browser (ops.rinx.win, Cloudflare Access)
  → POST /api/v1/staff/segments/preview/async (Pages Function adds X-RINX-STAFF-KEY)
  → api.rinx.win → feature_adjudication.prepare_filter() → Aurora count query
  → Poll GET /api/v1/staff/segments/preview/status/{previewId}
  → POST /api/v1/staff/segments/pull → S3 walk-list CSV + staff_ops.rinx_segment_exports row
  → DELETE /api/v1/staff/segments/exports/{exportId} removes S3 + export row (not voter tables)
```

**Health check:** `GET https://api.rinx.win/v1/health` → `segmentEngine: true`, `segmentEngineVersion: 2`

### 3.4 PR-16 — ARM review & public map overlay

```
Donor ARM (www) → POST api.rinx.win/v1/cluster/run
  → staff_ops.rinx_targeting_jobs (pending_review)
  → staff_ops.rinx_map_merge_signals (PR-16.5 hook)

Staff (ops.rinx.win) → ARM Review
  → POST /v1/staff/jobs/bulk-review (approve/reject checkboxes, one pass)
  → POST /v1/staff/jobs/bulk-commit (merge multiple reviewed jobs)
  → staff_ops.rinx_map_overlay_state (+ metadata mergedJobIds)
  → staff_ops.rinx_commit_audit

Nuclear ops (optional):
  → POST /v1/staff/public-input/clear-all (typed confirm, auto-backup to overlay_key=public_backup)
  → POST /v1/staff/public-input/restore

Queue list ordering (GET /v1/staff/jobs):
  unreviewed+pending_review first → reviewed+pending_review → rest by completed_at
Badge count (queue-summary): unreviewed AND pending_review only (server truth)

Public map (www) → GET /api/v1/public/map-state
  → CF function → api.rinx.win/v1/public/map-state
  → build_public_map_state_bundle() → clusterOverlay.byDistrict (sparse)
```

**Map data split (AWS vs static):**

| Layer | Authority today | Future |
|-------|-----------------|--------|
| PVI, CD boundaries, district meta | Repo / `deploy/data/*` | `s3://…/ops/map/` versioned bundles |
| Committed segment overlay | Aurora `rinx_map_overlay_state` + job `segments_json` | Same + optional S3 snapshot |
| Crowd merge signals | `rinx_map_merge_signals` (write on ARM complete) | PR-16.5 rolling merge |

**Health checks:**

```text
GET https://api.rinx.win/v1/public/map-state     → 200, clusterOverlay null until commit
GET https://www.rinx.win/api/v1/public/map-state → 200 (CF proxy)
```

---

## 4. Repository layout (local)

| Path | Purpose |
|------|---------|
| `C:\dev\rinx\` | Source repo |
| `C:\dev\rinx\deploy\` | Production static bundle (upload to Cloudflare) |
| `C:\dev\rinx-deploy\` | Mirror of deploy (byte-identical) |
| `C:\dev\rinx\infra\` | **This AWS work area** — architecture docs, Terraform |
| `C:\dev\rinx\infra\terraform\environments\staging\` | `api.rinx.win` Terraform + local state file |
| `C:\dev\rinx\services\targeting-api\` | FastAPI worker + segment engine + Dockerfile |
| `C:\dev\rinx\services\staff-studio\` | Segment Studio React app (`ops.rinx.win`) |
| `C:\dev\rinx\ops-deploy\` | Studio production bundle (alias `C:\dev\rinx-deploy-ops\`) |
| `C:\dev\rinx\scripts\` | build-deploy, build-ops-studio, ECR push, snapshot, migrations |
| `C:\dev\rinx\infra\snapshots\` | Pre-deploy rollback bundles (`snapshot-live-state.ps1`) |

### 4.1 Build & deploy www

```powershell
cd C:\dev\rinx
node scripts/build-deploy.mjs
# Upload entire C:\dev\rinx\deploy\ to Cloudflare static
```

Current asset cache bust: `?v=20260611-api-live` · SW cache `rinx-v17-api-live-jun11`

---

## 5. AWS inventory (as of last update)

### 5.1 Networking

| Resource | ID / name | Notes |
|----------|-----------|-------|
| VPC | `vpc-01b805264c9b61dc5` | `rinx-voter-vpc` 10.0.0.0/16 |
| Public subnets | `subnet-0e408741364cfc0b8`, `subnet-03e514e42122eb5b9` | ALB + ECS (staging plan) |
| Private subnets | `subnet-04843b62982396fc3`, `subnet-060b2cf70b039d071`, `subnet-04917cc1e5d79f1a1` | Aurora |

### 5.2 Data

| Resource | Identifier | Scale / notes |
|----------|------------|---------------|
| Aurora cluster | `rinx-voter-data-1` | aurora-postgresql, **available** |
| Cluster ARN | `arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1` | RDS Data API enabled |
| DB name (API) | `postgres` | Not `rinx` |
| Tables (kept) | `voter_registration`, `voter_history` | ~9.15M / ~36M rows |
| Multi-state metadata | `rinx_states`, `rinx_ingest_runs` | Layout class assigned **after** SoS file inspection (pre-merged / requires merge / special case) — [§4.3](./FUTURE-ARCHITECTURE.md#43-state-voter-file-heterogeneity-pr-10--pr-15) |
| Admin secret | `rds-db-credentials/.../rinxvoteradmin/...` | ECS task role read |
| Readonly secret | `rinx/nocodb-readonly` | Delegate nocoDB external source |
| Staff API key | `rinx/staff-api-key` | ECS `RINX_STAFF_API_KEY`; power-user scripts |
| **Staff end-user vault** | `rinx/staff-end-user-vault` | **Single export bundle** for general staff + power users (no AWS). Sync: `scripts/sync-staff-end-user-vault.ps1`. PR-21 → 1Password. |
| nocoDB admin | `nocoDB-admin-credentials` | Source for vault entry; not for daily staff after PR-21 |
| S3 raw NC | `s3://rinx-s3-nc-vote-data-bucket-1/nc/` | `ncvoter_Statewide.txt`, `ncvhis_Statewide.txt` (NC = **split** reg + history; other states vary — merged or special-case) |
| PR-15 ingest | `services/nc-ingest/`, `scripts/run-nc-ingest.ps1` | S3 → Aurora via `aws_s3`; manual upload trigger (not SoS auto-pull) |
| S3 ops docs | `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/` | This document |

### 5.3 Staging API (Terraform — partial)

| Resource | Status | Detail |
|----------|--------|--------|
| ACM cert | **ISSUED** | `api.rinx.win` arn: `...050c7586-0b02-4e0c-8ce4-399863ace69d` |
| ECR repo | **LIVE** | `100002491542.dkr.ecr.us-east-1.amazonaws.com/rinx-targeting-api` |
| ALB | **LIVE** | `rinx-staging-api-alb-312535880.us-east-1.elb.amazonaws.com` |
| ECS cluster/service | **LIVE** | `rinx-staging-cluster` / `rinx-staging-targeting-api` |
| Docker image | **LIVE** | ECR `:latest` via `codebuild-push-targeting-api.ps1` |
| Segment engine | **LIVE** | `/v1/staff/segments/*` (async preview, adjudication, export delete) |
| PR-16 HITL | **LIVE** | `/v1/staff/jobs/*`, `/v1/public/map-state`, migration `010_map_overlay.sql` |

### 5.4 Terraform state

| Item | Location |
|------|----------|
| Staging state (local) | `C:\dev\rinx\infra\terraform\environments\staging\terraform.tfstate` |
| Remote backend | Planned: `s3://rinx-terraform-state-100002491542` (global bootstrap not applied) |

---

## 6. Cloudflare

| Record | Purpose | Status |
|--------|---------|--------|
| `www` | Static site | **Live** |
| `_184a08dcca14d8ce9133b9671dea5e0c.api` CNAME | **ACM validation only** | **Done** — grey cloud; cert ISSUED |
| `api` CNAME → ALB | Production API traffic | **Live** — `api` → `rinx-staging-api-alb-312535880.us-east-1.elb.amazonaws.com` |
| `ops` | Segment Studio | **Live** — Cloudflare Pages custom domain (branch `production`) |

### ACM validation record (Phase B1)

| Field | Value |
|-------|-------|
| Type | CNAME |
| Name | `_184a08dcca14d8ce9133b9671dea5e0c.api` |
| Target | `_2d2a9e6d8e6406713451356d792ff98e.jkddzztszm.acm-validations.aws` |
| Proxy | **DNS only** (grey) |

---

## 7. IAM & credentials

| Context | Method |
|---------|--------|
| Human CLI / Terraform (local) | `aws login` then `aws configure export-credentials` (script does this automatically) |
| ECS task (staging) | Task role: `rds-data:ExecuteStatement` on cluster ARN + `secretsmanager:GetSecretValue` |
| Terraform | Uses exported session env vars — **not** the same credential chain as bare `aws login` |

**Account root** is currently used for CLI/Terraform. Consider IAM admin user + role for production ops.

---

## 8. Rollout phases & changelog

| Phase | Description | Status | Timestamp |
|-------|-------------|--------|-----------|
| PR-1–9 | Strike segments UI, map, demo features | Done | 2026-06-10 |
| NC Top 26 | Murphy + Edwards, filter/cache fixes | Done · www live | 2026-06-11 |
| Front-end live API wire | `api.rinx.win` meta + targeting-engine | Done · deploy built | 2026-06-11 |
| **B1** | Terraform: ACM + ECR | **Done** | **2026-06-11** |
| B2 | Cloudflare ACM validation CNAME | **Done** — cert ISSUED | 2026-06-11 |
| B3 | Terraform: ALB + ECS + HTTPS | **Done** | 2026-06-11 |
| C | Docker build → ECR push → ECS deploy | **Done** | 2026-06-11 |
| D | Cloudflare `api` → ALB CNAME | **Done** | 2026-06-11 |
| E | End-to-end live ARM STRIKE (Aurora) | **Done** | 2026-06-11 |
| F | Segment Studio (`ops.rinx.win`) + PR-20 hardening | **Done** | 2026-06-12 |
| G | PR-16 HITL commit + public map-state + ARM Review UI | **Done** | 2026-06-13 |
| H | PR-16 polish — bulk apply/commit, backup/restore, queue-first list, badge fix, cd118 433 | **Done** | 2026-06-13 |

### Last command run (B1)

```powershell
terraform apply -target=aws_acm_certificate.api -target=aws_ecr_repository.targeting_api -target=aws_ecr_lifecycle_policy.targeting_api -auto-approve
```

Working directory: `C:\dev\rinx\infra\terraform\environments\staging`

---

## 9. Operational commands

### 9.1 Terraform staging

```powershell
cd C:\dev\rinx
aws login
pwsh scripts/staging-terraform-apply.ps1 -Phase cert   # B1 — done
pwsh scripts/staging-terraform-apply.ps1 -Phase apply  # B3 — after ACM Issued
pwsh scripts/staging-terraform-apply.ps1 -Phase output
```

### 9.2 Container image (Phase C)

```powershell
pwsh scripts/codebuild-push-targeting-api.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1
```

### 9.3 Smoke tests

```powershell
curl https://api.rinx.win/v1/health
python C:\dev\rinx\scripts\smoke_aurora_cluster.py   # local venv, aurora mode
```

### 9.4 Pre-deploy snapshot

```powershell
pwsh C:\dev\rinx\scripts\snapshot-live-state.ps1 -Label pr-16-pre-deploy
# → infra/snapshots/<label>-<timestamp>/ROLLBACK.md
```

### 9.5 PR-16 migrations

```powershell
pwsh C:\dev\rinx\scripts\apply-map-overlay-migration.ps1
pwsh C:\dev\rinx\scripts\apply-public-input-backup-migration.ps1
```

### 9.6 Publish ops docs to S3

```powershell
pwsh C:\dev\rinx\scripts\publish-ops-docs.ps1
```

---

## 10. Cost notes (staging)

Rough idle monthly after full B3:

- ALB ~$16–22
- Fargate 0.5 vCPU / 1 GB × 1 task ~$15–18
- Aurora Serverless v2 (existing) — separate, already running
- Data transfer minimal at low traffic

Notify before scaling `desired_count` or ACU.

---

## 11. Roadmap pointers (not yet built)

| PR | Item |
|----|------|
| PR-12 | **Done** — Propensity + GOP Loyalty (primary / Trump-cycle / general) in `aurora_features.py` |
| PR-13 | ECS for www (optional — Node + static) |
| PR-14 | **Done (infra)** — `staff_ops` schema, `staff_ops.py` sync, `nocodb.tf`, `staff.rinx.win` ECS |
| PR-14.1 | **Done** — `provision-nocodb-staff-bases.ps1`; base **RINX Staff Workflow** on staff.rinx.win |
| PR-15 | **Done** — `services/nc-ingest/`, `scripts/run-nc-ingest.ps1` |
| PR-20a/b/c | **Done** — Segment engine + Studio at `ops.rinx.win` |
| PR-16 | **Done** — HITL commit gate + polish (bulk apply/commit, nuclear clear/restore) |
| PR-21a | **Done** — Donor ARM county/precinct scope, adaptive floor, public meta, www geo panel |
| PR-21b | **Done** — COI Tier B suggestions + Tier A `geo_presets`; Studio panel |
| PR-22b | **Done** — Cloudflare Access on ops; temp gate retired |
| PR-22c | **Done** — CF rate limit (cluster/run burst), origin `rate_limit.py`, ALB idle 120s, www 429 retry |
| PR-20d | **Done** — Saved segment definitions API + Studio (replaces localStorage) |
| PR-16.5 | **Queued** — Reflexive crowd overlay merge (`rinx_map_merge_signals`) |
| PR-17+ | EventBridge open-loop event plane (see [FUTURE-ARCHITECTURE.md](./FUTURE-ARCHITECTURE.md) §3) |
| PR-18+ | Anedot webhook → national donor/voter identity (§2) |
| PR-19+ | xAI agent swarm on AWS (§3.6) |

**Future-proofing summary** (full spec in [FUTURE-ARCHITECTURE.md](./FUTURE-ARCHITECTURE.md)):

1. **Anedot donors** — Webhook ingress → identity match against `voter_registration` / append `donor_contributions`, or create provisional donor identity when unregistered or ahead of state mirror.
2. **Emergent open loop** — Every browser, donor, staff, volunteer, and agent action emits events on a shared bus; consumers include targeting refresh, analytics, HITL, and future agents.
3. **Bleeding-edge** — Additional specs appended incrementally in FUTURE-ARCHITECTURE §4.

See `C:\dev\rinx\docs\ROADMAP-2026-06-11.md` for full DAG.

---

## 12. Contacts & conventions

- **Prod site:** https://www.rinx.win/
- **API:** https://api.rinx.win/
- **Segment Studio:** https://ops.rinx.win/ (staff only, Cloudflare Access)
- **FEC committee:** C00950824
- **Tagging:** `Project=rinx-win`, `ManagedBy=terraform`, `Environment=staging` (API stack)

---

*Auto-maintained: update this file and `LATEST-STATUS.json` after each infra milestone, then run `publish-ops-docs.ps1`.*