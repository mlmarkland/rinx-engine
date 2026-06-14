# Deploy RINX to www.rinx.win

Production is **static on Cloudflare Pages** (`rinx-win-main`, branch `main`). The donor browser calls **`https://api.rinx.win`** directly for live ARM STRIKE (Aurora). Segment Studio is a separate surface at **`https://ops.rinx.win`**.

**Cloudflare agent deploy:** see [DEPLOY-cloudflare.md](./DEPLOY-cloudflare.md).

## 0. Build the deploy bundle

From `C:\dev\rinx`:

```powershell
node scripts/build-deploy.mjs
```

Output (always **two identical copies**):

- **`C:\dev\rinx\deploy\`** — primary
- **`C:\dev\rinx-deploy\`** — redundant alias (same bytes)

**Upload the entire `deploy/` folder** via `node scripts/deploy-cloudflare.mjs --www`. Do not copy individual files — partial deploys break the site.

## Architecture (production)

```
Browser (www.rinx.win)
  ├── static assets from Cloudflare Pages
  └── POST https://api.rinx.win/v1/cluster/run  (meta tag rinx-targeting-api)
        → ECS FastAPI → Aurora voter_registration + voter_history
        → KMeans segments → UI table, map overlay, ops export

Staff (ops.rinx.win) — separate deploy
  └── /api/* proxied to api.rinx.win with X-RINX-STAFF-KEY (Segment Engine)
```

**Local dev only:** `serve.mjs` on `:3001`/`:3002` bridges `/api/targeting/*` to a local Python worker.

```powershell
$env:PORT = "3002"
$env:TARGETING_API_URL = "http://127.0.0.1:8000"
cd C:\dev\rinx\deploy
node serve.mjs
```

## Production surfaces

| Host | Build | Deploy |
|------|-------|--------|
| `www.rinx.win` | `node scripts/build-deploy.mjs` | `node scripts/deploy-cloudflare.mjs --www` |
| `ops.rinx.win` | `node scripts/build-ops-studio.mjs` | `node scripts/deploy-cloudflare.mjs --ops` (branch **`production`**) |
| `api.rinx.win` | `pwsh scripts/codebuild-push-targeting-api.ps1` | ECS force-new-deployment |

## Post-deploy verification

```powershell
# Donor site
curl -sI https://www.rinx.win/ | Select-Object -First 1

# Live API (Aurora)
curl -s https://api.rinx.win/v1/health

# Smoke (from repo)
$env:RINX_BASE = "https://www.rinx.win"
node scripts/smoke-targeting.mjs
```

Browser checklist:

1. Nav shows **Strike Segments**
2. Add strike targets → **ARM STRIKE** → results table (no `DEMO MODE` badge when API healthy)
3. **SHOW ON MAP** → purple segment borders

## Admin — commit public overlay (PR-8 / PR-16)

1. Open `https://www.rinx.win/admin.html`
2. Login → production `X-RINX-API-Key`
3. **Strike Segments — commit to public map**
4. **Preview** a run → **Commit** → visitors see overlay via `/api/map-state`

**PR-16 (in progress):** HITL gate — public overlay only after staff `committed` state.

## Persistent data

Static bundle ships JSON under `data/` (PVI, overlay, jobs). Committed overlay and job history also sync to Aurora `staff_ops` when API is configured.

## References

- [DEPLOY-cloudflare.md](./DEPLOY-cloudflare.md) — Pages tokens, `--www` / `--ops`
- [ROADMAP-2026-06-11.md](./ROADMAP-2026-06-11.md) — PR plan
- [infra/ARCHITECTURE-AND-OPS.md](../infra/ARCHITECTURE-AND-OPS.md) — AWS inventory