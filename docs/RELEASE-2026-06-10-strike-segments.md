# Release: Strike Segments targeting stack

**Date:** 2026-06-10  
**Branch merged:** `feat/targeting-engine-pr1-3` → `master`  
**Head:** `pr7-rc` (see `BUILD.json` on deploy)

## Summary

RINX now ships a full **Strike Segments** workflow: arm your strike list, get voter outreach ranges by district, preview them on the battle map, and export or print a brief. Built on the existing UX improvements (1–25) without competing with battle cards, seat risk, or the impact simulator.

## What's new

### Frontend (PR-4+5)
- **STRIKE SEGMENTS** section replaces the old PYTHON ENGINE stub
- **ARM STRIKE** runs segmentation for districts on your strike list (or full Top 25)
- Results table with **HOT / WARM / COLD** hit ratings and explain panel
- **SHOW ON MAP**, **DOWNLOAD OPS PACKAGE**, **PRINT OPS BRIEF**, **CLEAR ARM RUN**
- Purple segment overlay on the battle map; gold strike borders still take priority
- Demo fallback when the Python worker is offline

### Backend (PR-1–3)
- FastAPI targeting worker (`services/targeting-api/`) with KMeans clustering
- Node bridge in `serve.mjs`: `POST/GET /api/targeting/run`, latest run, commit overlay
- Demo voter features (`data/voter-features-demo.json`, 290 segments / 29 CDs)
- Smoke test: `node scripts/smoke-targeting.mjs`

## Run locally

**Terminal 1 — Python worker**
```powershell
cd C:\dev\rinx\services\targeting-api
.\.venv\Scripts\Activate.ps1
$env:RINX_VOTER_FEATURES="C:\dev\rinx\data\voter-features-demo.json"
uvicorn main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Site + API bridge**
```powershell
cd C:\dev\rinx
$env:TARGETING_API_URL="http://127.0.0.1:8000"
node serve.mjs
```

Open http://localhost:3001/ → add strike targets → **ARM STRIKE**.

## Verified before merge
- Smoke test: 28 segments, 155,517 voters in range for strike list `[5, 6, 4]`
- Served HTML includes STRIKE SEGMENTS UI, map Segments toggle, and targeting JS

## UX non-collision (unchanged)
- Strike list remains the default ammo input; no new hero counter
- **CLEAR ARM RUN** clears overlay only — strike list, cards, and simulator stay
- User-facing copy uses **segments** and **ARM STRIKE**, not KMeans/cluster on the homepage

## Also shipped (post-merge)
- **PR-6** — Simulator footnote + capped efficiency boost on challengers/defeated
- **PR-7** — Unified ops export (targets + segments CSV/print)
- **PR-8** — Admin commit overlay UI
- **PR-9** — Methodology transparency (`#targeting-engine`)
- Demo hit tiers calibrated (HOT ≥ 0.67 · WARM ≥ 0.58 on demo store)
- Ops Brief print header with RINX horizontal logo

## Known limits
- Voter features are **demo data** until Aurora NC ingest (PR-10+)
- Live arm runs require the Python worker on `:8000`

## Next up
See `docs/ROADMAP-2026-06-11.md` — PR-10 Aurora schema, PR-11 DB adapter, ECS/nocoDB staff plane