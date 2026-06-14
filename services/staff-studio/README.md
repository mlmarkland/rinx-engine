# RINX Segment Studio (PR-20b/c)

Political-professional GUI for the Segment Engine on **`https://ops.rinx.win`**.

**Version:** 0.3.0 · **Status:** Production (Cloudflare Pages `rinx-ops-main`, branch **`production`**)

## Features (shipped)

- **ARM Review** (PR-16): queue donor ARM jobs → preview → approve/reject → commit to public Battle Map
- Home badge: awaiting-review count from `GET /v1/staff/jobs/queue-summary`
- 3-step wizard: Geography → Criteria & engagement → Review & pull
- Engagement band presets (primary fighter, propensity, GOP loyalty)
- Filter adjudication with “Effective criteria” callout
- Async preview + polling (heavy filters supported; up to ~5 min)
- Per-step **Reset selections**
- Saved segments + recent exports with **Delete** (purges S3 CSV via API)
- Cloudflare Access gate; staff key injected by Pages Function proxy

## Local dev

```powershell
cd C:\dev\rinx\services\staff-studio
# Optional: .env.local with RINX_STAFF_API_KEY and VITE_API_TARGET=https://api.rinx.win
npm run dev
```

Open http://localhost:3002 — Vite proxies `/api/*` to `api.rinx.win` with `X-RINX-STAFF-KEY` from env.

## Production build & deploy

From repo root:

```powershell
node scripts/build-ops-studio.mjs
node scripts/deploy-cloudflare.mjs --ops
```

- Bundle: `ops-deploy/` (alias `C:\dev\rinx-deploy-ops\`)
- Pages project: `rinx-ops-main` · branch: **`production`** (custom domain `ops.rinx.win`)
- Pages secret: `RINX_STAFF_API_KEY` (from AWS `rinx/staff-api-key`)

## API

Studio calls same-origin `/api/v1/staff/*` (Pages Function adds staff key). Engine + PR-16 job routes live on `api.rinx.win`.

| Area | Paths |
|------|-------|
| Segment engine | `/v1/staff/segments/*` |
| ARM HITL | `/v1/staff/jobs`, `/v1/staff/jobs/{id}/review`, `.../commit`, `/v1/staff/map-overlay` |

**Delete scope:** Removes walk-list CSV from S3 and `staff_ops.rinx_segment_exports` row. Does **not** delete Aurora voter registration or history.