# RINX Targeting API (PR-2 + PR-14 staff ops + PR-20 segment engine)

FastAPI worker for strike-segment clustering (KMeans per district) and Segment Engine preview/pull.

## Setup

```powershell
cd C:\dev\rinx\services\targeting-api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

## Run (demo JSON — local default)

```powershell
$env:RINX_FEATURE_SOURCE="demo"
$env:RINX_VOTER_FEATURES="C:\dev\rinx\data\voter-features-demo.json"
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

## Run (Aurora NC — PR-11 + PR-12 history features)

Uses RDS Data API (no VPC tunnel). PR-12 computes **Propensity**, **GOP Loyalty** (primary / Trump-cycle / general), and cross-ballot penalty from `voter_history`. Config: `nc_history_config.py`, adjudication: `feature_adjudication.py`.

Requires AWS credentials and NC districts (`NC-01` … `NC-14`).

```powershell
$env:RINX_FEATURE_SOURCE="aurora"
$env:AWS_DEFAULT_REGION="us-east-1"
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

## Staff ops sync (PR-14)

When Aurora is configured, every `POST /v1/cluster/run` upserts `staff_ops.rinx_targeting_jobs` for nocoDB.

- `GET /v1/health` → `staffOpsSync: true`, `segmentEngine: true`
- `POST /v1/staff/jobs/sync` — manual/backfill sync (optional `X-RINX-STAFF-KEY`)
- `PATCH /v1/staff/jobs/{id}/review` — mark reviewed via API

## PR-21a — ARM geography scope (shipped 21a-1…21a-6)

`POST /v1/cluster/run` accepts optional `geography`:

```json
{
  "districts": ["NC-03", "NC-11"],
  "geography": {
    "state": "NC",
    "counties": ["GREENE", "BUNCOMBE"],
    "precincts": [{ "county": "DUPLIN", "precinct": "ALBE" }]
  },
  "options": { "minPrimaryPropensity": null }
}
```

- Aurora ARM clusters at **precinct** grain (`precinct_features.py`, `arm_geo.py`)
- Geography must cover **every** strike-list CD when narrowed (Q2: no sub-CD scope)
- Validation 400: `Geo must incl ≥1 county per district; missing NC-XX`
- `minPrimaryPropensity: null` → adaptive floor per district (`cluster.py`); explicit float still overrides
- Segments include `geography.counties`, `geography.topPrecincts` (max 5), `hitRatingMode` (relative overlay)
- Public county/CD picker: `GET /v1/public/arm/meta` — no auth, `Cache-Control: public, max-age=86400`

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/v1/public/arm/meta` | `countiesByCd` for donor geo panel |
| `POST` | `/v1/cluster/run` | Optional `geography`; precinct rollup when `featureSource=aurora` |

Tests: `python -m unittest test_pr21a_arm_geo.py` · live matrix: `node scripts/stress-arm-geo.mjs`

## Anedot webhook (validation stub — PR-17)

Configure Anedot dashboard webhook URL: `https://api.rinx.win/v1/ingest/anedot/webhook`

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/v1/ingest/anedot/webhook` | Anedot donation events (stub returns 200; full ingest PR-17) |
| `GET` | `/v1/ingest/anedot/webhook` | URL validation / health probe |
| `HEAD` | `/v1/ingest/anedot/webhook` | Anedot preflight |

Secret: AWS SM `rinx-anedot-webhook` (env `RINX_ANEDOT_WEBHOOK_SECRET_ID`). Exploration: `docs/ANEDOT-ZAPIER-EXPLORATION.md`.

Tests: `python -m unittest test_anedot_webhook.py`

## PR-16 — ARM review & public map commit

Apply migrations before deploy:

```powershell
pwsh scripts/apply-map-overlay-migration.ps1
pwsh scripts/apply-public-input-backup-migration.ps1
```

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/v1/staff/jobs` | ARM list — queue-first sort; `limit` ≤ 200 |
| `GET` | `/v1/staff/jobs/queue-summary` | Badge: `unreviewed` + `pending_review` count |
| `GET` | `/v1/staff/jobs/{id}` | Job detail + top segments preview |
| `POST` | `/v1/staff/jobs/bulk-review` | Bulk apply approve/reject decisions |
| `POST` | `/v1/staff/jobs/bulk-commit` | Merge-commit reviewed jobs to public map |
| `POST` | `/v1/staff/jobs/{id}/commit` | Single-job commit (break-glass) |
| `POST` | `/v1/staff/jobs/{id}/reject` | Single-job reject + audit |
| `PATCH` | `/v1/staff/jobs/{id}/review` | Single-job review (break-glass) |
| `DELETE` | `/v1/staff/map-overlay?actor=` | Light clear (visitor hatch only) |
| `GET` | `/v1/staff/public-input/status` | Overlay + backup status |
| `POST` | `/v1/staff/public-input/clear-all` | Nuclear clear + auto-backup (`confirmPhrase` required) |
| `POST` | `/v1/staff/public-input/restore` | Restore from `public_backup` snapshot |
| `GET` | `/v1/public/map-state` | Unauthenticated committed `clusterOverlay` |

`rinx_map_overlay_state`: `overlay_key=public` (live) · `public_backup` (latest snapshot). `rinx_map_merge_signals` = PR-16.5 crowd-merge hook.

## Segment Engine (PR-20 — staff key required in prod)

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/v1/staff/segments/meta` | NC counties, CDs, elections, band presets, caps |
| `POST` | `/v1/staff/segments/preview` | Sync preview |
| `POST` | `/v1/staff/segments/preview/async` | Start async preview (Studio) |
| `GET` | `/v1/staff/segments/preview/status/{id}` | Poll async preview |
| `POST` | `/v1/staff/segments/pull` | Materialize walk-list CSV → S3 |
| `GET` | `/v1/staff/segments/{exportId}` | Export status |
| `GET` | `/v1/staff/segments/{exportId}/rows` | Paginated rows |
| `DELETE` | `/v1/staff/segments/exports/{exportId}` | Delete S3 CSV + export row (not voter tables) |

Smoke: `node scripts/smoke-segment-engine.mjs` · CLI: `pwsh scripts/pull-segment.ps1 -PreviewOnly`

## PR-21b — COI geo presets & Tier B suggestions

Apply migrations (county pres reference + COI tables):

```powershell
pwsh scripts/apply-county-pres-migration.ps1
pwsh scripts/apply-geo-presets-migration.ps1
pwsh scripts/run-county-pres-ingest.ps1 -State NC -SkipDownload -ApplyDb
pwsh scripts/run-coi-tier-b.ps1 -State NC -Persist
```

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/v1/staff/coi/run-tier-b` | Run Tier B engine; optional `persist` (default true) |
| `GET` | `/v1/staff/coi/suggestions` | List suggestions (`state`, `status=pending`) |
| `POST` | `/v1/staff/coi/suggestions/{id}/promote` | Promote to Tier A `geo_presets` |
| `POST` | `/v1/staff/coi/suggestions/{id}/dismiss` | Dismiss suggestion |
| `GET` | `/v1/staff/geo-presets` | List staff-curated presets |
| `POST` | `/v1/staff/geo-presets` | Create manual preset |

Tier B signals: adjacent counties + (`primary_corr` ≥ 0.7 OR `trump_file_corr` ≥ 0.7 OR `results_sim` ≥ 0.85 from `reference.county_pres_results`). Never auto-applied.

Tests: `python -m unittest test_coi_tier_b.py`

## Cluster endpoints

- `GET /v1/health`
- `POST /v1/cluster/run` — body: `{ strikeList, preset, districts, linkedByDistrict, options }`
- `GET /v1/cluster/run/{jobId}`

Node bridge (`serve.mjs`) calls this service via `TARGETING_API_URL` (default `http://127.0.0.1:8000`).

## Deploy (ECS)

```powershell
pwsh scripts/codebuild-push-targeting-api.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1
```

Dockerfile copies all `*.py` modules into the image.

## Regenerate demo features

```powershell
cd C:\dev\rinx
node scripts/build-voter-features-demo.mjs
```