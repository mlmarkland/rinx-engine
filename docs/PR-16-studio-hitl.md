# PR-16 — Studio HITL: ARM review & public map commit

| Field | Value |
|-------|-------|
| **Status** | **Shipped + polish** — 2026-06-13 (migrations 010/011 + bulk HITL + nuclear clear/restore) |
| **Rollback snapshot** | `infra/snapshots/pr-16-pre-deploy-2026-06-12T015516` · `scripts/snapshot-live-state.ps1` |
| **Surface** | **Segment Studio** (`ops.rinx.win`) — not nocoDB |
| **Depends on** | PR-20 (shipped), `staff_ops.rinx_targeting_jobs`, staff API key |
| **Blocks** | Trustworthy public Battle Map overlay; PR-19 agent assist |

---

## Three staff planes (binding)

| Plane | Host | Persona | Job |
|-------|------|---------|-----|
| **A. Studio** | `ops.rinx.win` | Principal, political pros | **Compose** segments · **Review & commit** donor ARM runs to public map |
| **B. Campaign router** | `staff.rinx.win` (nocoDB today) or **future platform** | Junior staff, volunteers, comms | **Execute** on approved segments — SMS, social, door knock, field ops routing |
| **C. API / CLI** | `api.rinx.win`, scripts | Power users | Break-glass review, ingest, automation |

**PR-16 lives entirely in plane A.** nocoDB does not review ARM runs or commit map overlays.

### What nocoDB / successor is for (not PR-16)

After segments exist (from Studio pulls or committed ARM context), general staff route **campaign tasks**:

- SMS blast to segment X
- Push latest video to social against HOT districts
- Door-knock assignments / walk-list handoff to field
- Comms/ops/marketing queue — verbs, not voter SQL

That plane needs PR-14.2 redesign (or Retool/Airtable/etc.). **Deferred** until Markland use cases — does not block PR-16.

---

## Problem

Donor **ARM STRIKE** runs complete on `www.rinx.win` → Aurora `staff_ops.rinx_targeting_jobs` with `status=pending_review`.

**Before PR-16:** review via CLI only; public map overlay informal (`cluster-overlay.json` / `serve.mjs`).

**After PR-16:** Studio **ARM Review** queue on `ops.rinx.win` — formal **Review** → **Commit to public map**; live overlay via `GET /v1/public/map-state` (www proxies `/api/v1/public/map-state`).

---

## Formal workflow

```
Donor: ARM STRIKE on www
  → POST api.rinx.win/v1/cluster/run
  → Aurora: status=pending_review, review_status=unreviewed

Staff: Studio → ARM Review queue
  → Preview job summary (districts, segments, voters, preset)
  → Check Approve/Reject per unreviewed row
  → [Apply decisions]  POST /v1/staff/jobs/bulk-review  (single pass)
  → [Commit]           POST /v1/staff/jobs/bulk-commit  (merges all reviewed jobs)

Break-glass (per job): PATCH /v1/staff/jobs/{id}/review · POST .../commit

All www visitors: Battle Map #battle-map
  → GET /api/v1/public/map-state (CF function → api.rinx.win)
  → clusterOverlay from rinx_map_overlay_state → committed job only
  → Sparse overlay: only CDs with donor/PAC/AI input (see CAMPAIGN-MODES.md § A)
  → Campaign 1 palette: Red v Burnt Orange overlays (not purple); PVI red/blue base unchanged
```

**Segment Studio “Send for review”** (walk-list exports) is a **separate** queue — routes toward plane B (campaign execution), not public map commit. Wire in PR-16b or PR-17; do not conflate with ARM commit.

---

## API additions (targeting-api)

| Method | Path | Behavior |
|--------|------|----------|
| `GET` | `/v1/staff/jobs` | List jobs — **queue-first sort**; `limit` up to 200; filter `status`, `reviewStatus` |
| `GET` | `/v1/staff/jobs/{id}` | Job summary + top segments preview |
| `GET` | `/v1/staff/jobs/queue-summary` | Badge count: `unreviewed` + `pending_review` only (`no-store`) |
| `POST` | `/v1/staff/jobs/bulk-review` | Apply many approve/reject decisions in one pass |
| `POST` | `/v1/staff/jobs/bulk-commit` | Merge-commit all reviewed jobs to public overlay |
| `POST` | `/v1/staff/jobs/{id}/commit` | Single-job commit (break-glass) |
| `POST` | `/v1/staff/jobs/{id}/reject` | Single-job reject + audit |
| `PATCH` | `/v1/staff/jobs/{id}/review` | Single-job review (break-glass) |
| `DELETE` | `/v1/staff/map-overlay?actor=` | Light clear — removes visitor hatch only |
| `GET` | `/v1/staff/public-input/status` | Active overlay + backup metadata |
| `POST` | `/v1/staff/public-input/clear-all` | Nuclear clear; requires `confirmPhrase: "Delete All Public Input"`; auto-backup |
| `POST` | `/v1/staff/public-input/restore` | Restore last backup to public overlay |
| `GET` | `/v1/public/map-state` | Unauthenticated — `clusterOverlay` from committed/merged jobs |

Break-glass CLI: `scripts/review-arm-job.ps1`.

**Aurora migrations:**
- `010_map_overlay.sql` — `rinx_map_overlay_state`, `rinx_map_merge_signals` → `apply-map-overlay-migration.ps1`
- `011_public_input_backup.sql` — `public_backup` row, `restore` audit action → `apply-public-input-backup-migration.ps1`

**Commit guard:**

```python
# Pseudocode
if job.review_status != "reviewed":
    raise 409 "Review required before commit"
if job.status == "committed":
    raise 409 "Already committed"
```

---

## Studio UI (ops.rinx.win)

### New nav: **ARM Review** (or tab on Home)

| Column | Source |
|--------|--------|
| Job ID | `job_id` |
| Completed | `completed_at` |
| Districts / segments / voters | summary fields |
| Preset | `preset` |
| Review status | `review_status` |
| Map status | `status` |

**Per row:** Preview · Approve checkbox · Reject checkbox (unreviewed only).

**Footer actions (same slot):**
1. **Apply decisions (N)** — modal for reviewer/rejector names → `bulk-review`
2. **Commit (N)** — green button when reviewed jobs await commit → `bulk-commit` (merged overlay)

**List hygiene:**
- **Clear completed list** — hides committed/rejected from Studio view (`rinxArmDismissedJobs`); auto after commit
- Committed rows remain in Aurora (audit/history); badge uses server count only

**Nuclear (bottom):**
- **Clear All Public Segments** — 3 steps; step 3 types `Delete All Public Input`; auto-backup
- **Restore Public Input** — beside clear when backup exists

**Home page** — badge “N” from `queue-summary` (server truth); refetches on return from ARM Review.

### Non-goals (PR-16)

- nocoDB grids for ARM review
- Auto-commit without human approve
- Campaign SMS/social/door routing (plane B)
- National per-CD heatmap toggle (future PR per CAMPAIGN-MODES.md § B)

---

## Public map delivery (www)

**Shipped (option A):** `api.rinx.win/v1/public/map-state` + www CF function proxy. `district-map.js` polls `/api/v1/public/map-state` then `/api/map-state` (local `serve.mjs` fallback). Map polls every 60s.

PVI / district meta remain static in deploy bundle; **overlay authority** is Aurora. Future PR: versioned `s3://…/ops/map/` for geojson, PVI, meta — same API shape.

---

## Audit & compliance

Every commit/clear/reject → `staff_ops.rinx_commit_audit` with `actor`, `districts`, timestamp.

Methodology FAQ already states: public overlay only after staff commit. PR-16 makes that true in production.

---

## Exit criteria

- [x] Infrastructure: Studio ARM Review queue + API commit guard + map-state live (2026-06-13)
- [x] `cd118.geojson` 433 features (ND/SD/WY/ID/VT/DE/RI CDs)
- [x] Segment borders red / burnt orange; strike list gold unchanged
- [x] `review-arm-job.ps1` break-glass path preserved
- [x] nocoDB not required for any step
- [ ] **Operational:** apply + commit **9 awaiting jobs** in ops.rinx.win (principal — live as of 2026-06-13)
- [ ] Nuclear clear + restore exercised once (optional principal)

---

## PR-16 scope checklist (locked)

| # | Item | In PR-16 |
|---|------|----------|
| 1 | Studio ARM Review queue + approve/commit | ✓ |
| 2 | API `GET /v1/staff/jobs`, `POST .../commit` + review guard | ✓ |
| 3 | Public `map-state` from Aurora committed/merged state | ✓ |
| 4 | Fix `cd118.geojson` — add **ND, SD, WY, ID** at-large CDs | ✓ |
| 5 | Segment overlay palette: **red** (incumbent) / **burnt orange** (challenger); drop purple | ✓ |
| 6 | Keep **yellow** strike list, **green** battle cards, **HOT/WARM/COLD** badges | ✓ |
| 7 | Hook for reflexive crowd merge (`map_overlay_state` or equivalent) | ✓ schema |
| 8 | Reflexive merge algorithm (staff-less) | PR-16.5 / event plane |
| 9 | National heatmap toggle | Future PR |
| 10 | AK federal CD / state flipbook | Deferred |

**Non-NC:** no demo ARM on map for un-ingested states; strike list + battle cards unchanged.

## Deploy (production — 2026-06-13)

**Before risky deploys:** `pwsh scripts/snapshot-live-state.ps1 -Label <tag>` → `infra/snapshots/<tag>-<timestamp>/` with `ROLLBACK.md`.

```powershell
pwsh scripts/apply-map-overlay-migration.ps1
pwsh scripts/apply-public-input-backup-migration.ps1
pwsh scripts/codebuild-push-targeting-api.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1
node scripts/build-ops-studio.mjs
node scripts/build-deploy.mjs
node scripts/deploy-cloudflare.mjs --www --ops
```

**Verify:**

```powershell
curl https://api.rinx.win/v1/public/map-state
curl https://www.rinx.win/api/v1/public/map-state
```

Expect `clusterOverlay: null` until first staff commit.

---

## References

- `services/targeting-api/staff_ops.py` — upsert, review, commit audit
- `scripts/review-arm-job.ps1` — CLI review (break-glass)
- `scripts/snapshot-live-state.ps1` — pre-deploy rollback snapshot
- `scripts/apply-map-overlay-migration.ps1` — migration 010
- `scripts/apply-public-input-backup-migration.ps1` — migration 011
- `docs/CONTEXT-PORT.md` — session handoff (v2026-06-13)
- `docs/PR-20-segment-studio.md` — Studio scope
- `docs/PR-14.2-staff-plane-redesign.md` — plane B deferred
- `docs/ROADMAP-REEVAL-2026-06-12.md` — PR-16 priority