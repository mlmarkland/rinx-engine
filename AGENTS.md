# RINX PAC — project rules (Grok / Cursor)

Repo: `C:\dev\rinx` · Production: `https://www.rinx.win` · API: `https://api.rinx.win`

## Identity & compliance

- Describe RINX PAC exactly as: **independent America First Super PAC** dedicated to primary challenges against RINOs and backing hardline challengers.
- **FEC committee:** RINX PAC · **C00950824** · verify at https://www.fec.gov/data/committee/C00950824/
- **Never** claim candidate coordination, endorsements issued, or unverified victories.
- Public site shows **aggregated segments only** — no individual voter PII on rinx.win.
- Authoritative copy: `llms.txt`, `methodology.html`, live site.

## North star (one job per system)

| System | Job |
|--------|-----|
| Top 25 | WHO to discover |
| Strike list | YOUR committed WHO |
| Battle map / cards | WHERE / COST |
| Impact simulator | SCALE |
| Strike Segments | AMMO (ARM STRIKE) |

Consumer vocabulary: ARM STRIKE, segments, voters in range, Hit HOT/WARM/COLD. Do **not** expose KMeans/sklearn/Python on the donor path.

## Current engineering focus

Read **`infra/SESSION-LATEST.json`** then **`infra/LATEST-STATUS.json`** at session start (v1.30.0). Session recovery: `SESSION-RETURN.md` · `docs/CONTEXT-PORT.md` · `.grok/skills/rinx-pac/SKILL.md` · `.grok/rules/agency-console.md`. Grok session: `019ec48a-d8d7-79a0-b3cd-4fe3153ba78d`.

**www product frame:** **1A Agency Console** — FIND · FIX · FINISH · STACK with dual gradient (operator vs legacy supporter).

| Priority | Work |
|----------|------|
| **Now (eng)** | **Task 13** — metrics + failure loop (`docs/superpowers/plans/2026-06-14-1a-agency-pinball-loop.md`) |
| **Next** | Merge PR [#57](https://github.com/mlmarkland/rinx-engine/pull/57) · PR-17 full Anedot ingest · optional `anedot-pages.json` |
| **Parallel** | PR-17 donor ingest (webhook stub live) · PR-16.5 crowd merge (principal) |
| **Done (patron)** | Task 12 PR-12a/b/c — supporter session + paywall |
| **Done (Anedot)** | Webhook validation stub · exploration doc · PR #57 open |
| **Done (1A www)** | PR-1A-1…2d · operator doctrine · EFFECT MAP · FINISH A/B |
| **Done (infra)** | PR-21a/b geo · PR-16 HITL · PR-20 Studio · PR-22b/c · COG |
| **Paused** | nocoDB staff UX (PR-14.2; design ref: `docs/PR-14.2-staff-plane-redesign.md`) |

**Live www:** asset `20260614-1a-14` · **Anedot webhook:** `https://api.rinx.win/v1/ingest/anedot/webhook`

## Principal and HITL

Default Principal = **Montgomery Markland** (all verticals). RINX partial CoG → holder(s) in `rinx/cog-registry`; corporate full CoG → HITL all verticals. **Bidirectional:** `docs/PRINCIPAL-AND-HITL.md` ↔ `markland-makato-harness/docs/handoff/CORPORATE-AWS-MIGRATION-PLAN.md`.

## Hard guardrails

- **Do not** provision or iterate `staff.rinx.win` nocoDB UX until PR-14.2 redesign is approved.
- **Do not** expose `voter_registration` / `voter_history` in nocoDB grids or public APIs.
- **Do not** click **Sync metadata** on nocoDB external Postgres sources.
- **Do not** partial-deploy `www.rinx.win` — always upload the **full** `deploy/` or `rinx-deploy/` bundle (`node scripts/build-deploy.mjs`).
- **Run commands yourself** — AWS account `100002491542`, region `us-east-1`. Do not hand the user a runbook unless blocked on auth.

## Staff / ARM review (PR-16 polish — shipped)

- **Primary:** `ops.rinx.win` → **ARM Review** — checkboxes → **Apply decisions** → **Commit (N)** (merged overlay)
- **Badge:** server truth only (`unreviewed` + `pending_review`); list sorts queue-first, `limit=200`
- **Nuclear:** Clear All Public Segments (typed confirm + auto-backup) · Restore Public Input
- **Break-glass:** `scripts/review-arm-job.ps1` + `rinx/staff-api-key` (JSON field `apiKey`)
- **Public overlay:** `GET api.rinx.win/v1/public/map-state` · www `/api/v1/public/map-state`

## Pre-deploy rollback snapshot

Before warm/medium-risk deploys:

```powershell
pwsh scripts/snapshot-live-state.ps1 -Label <tag>
```

Writes `infra/snapshots/<tag>-<timestamp>/` (HTTP probes, ECS/ECR, Aurora staff_ops, CF bundle copies, `ROLLBACK.md`).

## AWS quick reference

| Resource | Value |
|----------|-------|
| Aurora | `rinx-voter-data-1` |
| ECS cluster | `rinx-staging-cluster` |
| Targeting API service | `rinx-staging-targeting-api` |
| S3 NC data | `s3://rinx-s3-nc-vote-data-bucket-1` |

## Deploy

**Always dual-copy on build** (verified identical):

| Surface | Build | Primary | Alias |
|---------|-------|---------|-------|
| www.rinx.win | `node scripts/build-deploy.mjs` | `deploy/` | `C:\dev\rinx-deploy\` |
| ops.rinx.win | `node scripts/build-ops-studio.mjs` | `ops-deploy/` | `C:\dev\rinx-deploy-ops\` |

After any www or Studio change, run the matching build script before deploy.

```powershell
cd C:\dev\rinx
node scripts/build-deploy.mjs
node scripts/build-ops-studio.mjs   # when Studio changed
node scripts/deploy-cloudflare.mjs --www --ops   # needs .env.cloudflare.local
```

Cloudflare agent access: `docs/DEPLOY-cloudflare.md` — user creates `.env.cloudflare.local` with API token + account ID.

Preview: `PORT=3002 TARGETING_API_URL=http://127.0.0.1:8000 node serve.mjs` from deploy folder.

## 1A Agency Console (shipped on www)

- **Operator path:** FIND → FIX (ARM) → FINISH (Sector Brief / Shooter Card / IE Receipt) → STACK (EFFECT MAP)
- **Legacy path:** CONTRIBUTE / SUPPORT THE FIGHT — FINISH hidden; passive accountability lexicon
- **Modules:** `js/agency-sort.js`, `agency-copy.js`, `agency-gates.js`, `agency-ab.js`, `agency-finish.js`, `agency-effect-map.js`, `agency-loop.js`
- **Metrics:** `finish_view`, `finish_share`, `finish_save`, `finish_print`, `operator_finish_share` via `RinxAgencyAb.trackFinish`
- **Tests:** `node scripts/test-agency-loop.mjs`
- **Spec:** `docs/superpowers/specs/2026-06-14-1a-agency-pinball-loop-design.md` · operator doctrine `docs/superpowers/specs/2026-06-14-operator-doctrine-design.md`

## Handoff docs (read when resuming)

1. `infra/LATEST-STATUS.json`
2. `docs/CONTEXT-PORT.md`
3. `docs/superpowers/plans/2026-06-14-1a-agency-pinball-loop.md`
4. `docs/ROADMAP-2026-06-11.md`
5. `docs/PR-20-segment-studio.md` (segment engine spec)
6. `infra/ARCHITECTURE-AND-OPS.md`

## Donor ARM geography (PR-21a — shipped)

- **Panel:** www **Narrow geography (optional)** — CD chips, county multi-select, `COUNTY|PRECINCT` textarea
- **Q2 binding:** geography must cover every strike-list CD — client toast: `Geo must incl ≥1 county per district`
- **API:** optional `geography` on `POST /v1/cluster/run`; `minPrimaryPropensity: null` = adaptive floor
- **Public meta:** `GET /v1/public/arm/meta` + static `data/nc-counties-by-cd.json`
- **Regression:** `node scripts/stress-arm-geo.mjs` · `python -m unittest test_pr21a_arm_geo.py`
- **Spec:** `docs/PR-21a-arm-geo-scope.md`

## Segment Engine + Studio (PR-20 + PR-16 — shipped)

- **Engine API:** `api.rinx.win/v1/staff/segments/*` (async preview, adjudication, export delete)
- **ARM HITL API:** `api.rinx.win/v1/staff/jobs/*`, `v1/public/map-state`
- **Studio:** `ops.rinx.win` — wizard + **ARM Review** · Pages **`production`** + Access + `/api` proxy
- **nocoDB:** `staff.rinx.win` — workflow inbox only (UX paused)
- **Delete scope:** S3 walk-list CSV + `rinx_segment_exports` row only — never `voter_registration` / `voter_history`

## Postgres MCP (read-only)

When using `rinx-postgres` MCP: **`staff_ops` schema only**. Allowed: workflow tables/views, segment export queue, ingest views. **Forbidden:** `voter_registration`, `voter_history`, bulk PII exports, `SELECT *` on voter tables.

## Code conventions

- Match existing style in `services/targeting-api/` (FastAPI) and `serve.mjs` / `js/` (Node).
- Migrations: `services/targeting-api/migrations/` — apply via `scripts/*.ps1` (PR-16: `apply-map-overlay-migration.ps1`).
- Focused diffs only — no drive-by refactors.