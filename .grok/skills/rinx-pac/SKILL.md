---
name: rinx-pac
description: >
  Bootstrap and continue work on RINX PAC (rinx.win) — independent America First Super PAC,
  FEC C00950824. Use when resuming RINX sessions, 1A Agency Console (FIND·FIX·FINISH·STACK),
  operator doctrine, PR-21b COI presets, PR-16.5 crowd merge, deploying to www.rinx.win or
  ops.rinx.win, AWS/Aurora/ECS ops, or any rinx.win / api.rinx.win task.
  Triggers: "RINX", "rinx.win", "strike segments", "ARM STRIKE", "segment engine", "Segment Studio",
  "ops.rinx.win", "Super PAC", "FEC C00950824", "1A agency", "operator doctrine". Run /rinx-pac at
  session start after context loss.
metadata:
  short-description: "RINX PAC session bootstrap + guardrails"
---

# RINX PAC — session bootstrap

You are continuing work on **RINX PAC** (`www.rinx.win`), an independent expenditure-only Super PAC (**FEC C00950824**).

## Step 1 — Read authoritative state (in order)

Use `SESSION-LATEST.json` → `LATEST-STATUS.json` → `sessionRecovery.bootstrapOrder` when resuming after context loss.

1. `infra/SESSION-LATEST.json` — Grok session ID + Anedot/Zapier open work + PR #57
2. `SESSION-RETURN.md` — one-page human resume
3. `infra/LATEST-STATUS.json` — current/next step + `continuityMode` + `sessionRecovery` block
4. `docs/ANEDOT-ZAPIER-EXPLORATION.md` — if Anedot, Zapier, or donate wiring is in scope
5. `docs/CONTEXT-PORT.md` — handoff, bootstrap prompt, §17 recovery checklist
6. `docs/PRINCIPAL-AND-HITL.md` — Principal / HITL / CoG delegate scope (corporate ↔ RINX)
7. `infra/COG-RUNBOOK.md` — **if principal unreachable or `continuityMode: active`**
8. `infra/SWARM-ORCHESTRATOR-CONTRACT.md` — Grok swarm machine-plane contract
9. `docs/superpowers/plans/2026-06-14-1a-agency-pinball-loop.md` — active www UX plan
10. `docs/superpowers/specs/2026-06-14-operator-doctrine-design.md` — dual gradient (operator vs legacy)
11. `docs/superpowers/specs/2026-06-15-operator-militancy-calibration.md` — operator tone ceiling (Musk benchmark)
12. `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md` — COG/KYC continuity (shipped)
13. `llms.txt` — FEC facts, public vocabulary, compliance copy
14. `docs/ROADMAP-2026-06-11.md` — PR plan and dependencies
15. `.grok/rules/agency-console.md` — 1A role gates, militancy ladder, metrics

For segment engine work, also read `docs/PR-20-segment-studio.md`.

## Step 2 — Apply binding rules

| Rule | Action |
|------|--------|
| nocoDB paused | Do **not** provision or iterate `staff.rinx.win` UX. Infra stays up. |
| Dual gradient | Operator = FIND·FIX·FINISH·STACK. Legacy = CONTRIBUTE path; no FINISH on legacy. |
| ARM review | Backup path: `scripts/review-arm-job.ps1` + `rinx/staff-api-key` |
| Deploy www | `node scripts/build-deploy.mjs` → `node scripts/deploy-cloudflare.mjs --www` |
| Deploy ops | `node scripts/build-ops-studio.mjs` → `node scripts/deploy-cloudflare.mjs --ops` (branch **production**) |
| Deploy API | `scripts/codebuild-push-targeting-api.ps1` + ECS force-new-deployment |
| PII | Public = aggregated segments only. No voter rows on rinx.win. |
| Coordination | Never imply candidate/campaign coordination. |
| Asset versions | `lazy-bundles.js` `RINX_ASSET_V` must match `index.html` `?v=` tags. |
| Execution | Run AWS/shell commands yourself (account `100002491542`, `us-east-1`). |

## Step 3 — Confirm current focus

From `LATEST-STATUS.json` (v1.30.0) + `SESSION-LATEST.json`:

- **Grok session:** `019ec48a-d8d7-79a0-b3cd-4fe3153ba78d` — resume via `SESSION-RETURN.md`
- **www product frame:** 1A Agency Console — FIND · FIX · FINISH · STACK
- **completed (patron):** Task 12 PR-12a/b/c — supporter session + paywall
- **completed (Anedot):** Webhook validation stub · Zapier exploration doc · PR #57 open
- **completed (infra):** PR-COG violence continuity — API `/v1/internal/cog/*`, runbook, swarm contract, Merkle trace
- **continuityMode:** `standby` — activate via `cog-activate-continuity.mjs` or dead-man heartbeat miss
- **currentStep:** Task 13 — metrics + failure loop
- **parallel:** PR-17 donor ingest (webhook stub → full ingest) · PR-16.5 crowd merge (principal)
- **Anedot:** `https://api.rinx.win/v1/ingest/anedot/webhook` · www link-only `donate-1` · Zapier triggers-only
- **live www:** asset `20260614-1a-14`
- **handoff:** `infra/SESSION-LATEST.json` · `docs/CONTEXT-PORT.md` · `docs/ANEDOT-ZAPIER-EXPLORATION.md`
- **www tests:** `node scripts/test-agency-loop.mjs` · `node scripts/smoke-www-proxy.mjs`
- **API tests:** `python -m unittest test_pr21a_arm_geo.py test_pr16_staff_ops.py test_cog_resolver.py` in `services/targeting-api`
- **continuity tests:** `node scripts/continuity-smoke.mjs`
- **rollback:** `infra/snapshots/` · `scripts/snapshot-live-state.ps1`
- **deferred:** PR-14.2 nocoDB implementation (Markland redesign TBD)
- **after doc edits:** `pwsh scripts/publish-ops-docs.ps1`

State what you read and what you will work on before writing code.

## Architecture cheat sheet

```
Donor → www.rinx.win (Cloudflare Pages main) — 1A Agency Console
Staff → ops.rinx.win (Segment Studio, Pages production + Access)
      → api.rinx.win (ECS FastAPI — cluster + segment engine)
      → Aurora rinx-voter-data-1 (~9M NC reg / ~36M history)
Workflow → staff.rinx.win (nocoDB ECS, infra only — UX paused)
```

**North star:** Top 25 = WHO · Strike list = YOUR WHO · Map = WHERE · Simulator = SCALE · Segments = AMMO

**1A beats:** FIND → FIX → FINISH → STACK (EFFECT MAP converging-fire banner)

## 1A module map

| File | Role |
|------|------|
| `js/agency-sort.js` | Self-sort modal/refined rails; `rinxRole`; inference stub |
| `js/agency-copy.js` | Operator vs legacy lexicon |
| `js/agency-gates.js` | FINISH/FIX/EFFECT gates by role |
| `js/agency-ab.js` | Cohort A/B; role-weighted finish pick; `trackFinish` |
| `js/agency-finish.js` | Sector Brief / Shooter Card / IE Receipt; canvas share |
| `js/agency-effect-map.js` | FIX\|EFFECT toggle; STACK banner; post-FINISH prompt |
| `js/agency-loop.js` | Beat state machine |
| `js/district-map.js` | `setFixMapMode` / `setEffectMapMode` |

## Postgres MCP guardrails

If `rinx-postgres` MCP is available:

- **Scope:** `staff_ops` only (`rinx_targeting_jobs`, `rinx_segment_exports`, `v_ingest_*`, `v_commit_audit`)
- **Never query:** `voter_registration`, `voter_history`, or export walk-list PII via MCP
- **Setup:** `pwsh scripts/sync-postgres-mcp-env.ps1` (requires `aws login`)

## Key paths

| Path | Purpose |
|------|---------|
| `services/targeting-api/` | FastAPI cluster + segment engine |
| `services/staff-studio/` | Segment Studio React app |
| `js/agency-*.js` | 1A Agency Console modules |
| `scripts/build-ops-studio.mjs` | Ops deploy bundle |
| `scripts/deploy-cloudflare.mjs` | Cloudflare Pages deploy |
| `scripts/publish-ops-docs.ps1` | S3 handoff mirror |
| `infra/COG-RUNBOOK.md` | Principal dead — machine plane + KYC gates |
| `scripts/cog-heartbeat.mjs` | Principal daily heartbeat (cron while alive) |
| `scripts/cog-activate-continuity.mjs` | Activate `continuityMode: active` |
| `scripts/cog-publish-trace.mjs` | Merkle holder attestation trace |
| `infra/SESSION-LATEST.json` | Grok session + Anedot open work |
| `SESSION-RETURN.md` | One-page session resume |
| `docs/ANEDOT-ZAPIER-EXPLORATION.md` | Zapier use cases; programmatic donate wiring |
| `docs/CONTEXT-PORT.md` | Session recovery bootstrap |
| `services/targeting-api/anedot_webhook.py` | Anedot webhook validation stub |
| `C:\dev\rinx-deploy\` | Redundant www deploy copy |

## Public vocabulary (donor-facing)

**Operator path:** FIND, FIX, FINISH, ARM STRIKE, EFFECT MAP, STACK, segments, voters in range, Hit HOT/WARM/COLD.

**Legacy supporter path:** CONTRIBUTE, SUPPORT THE FIGHT, accountability — not STRIKE/FINISH verbs.

Do **not** use on consumer path: KMeans, sklearn, Python engine, cluster manifest.

## FEC citation (mandatory in summaries)

Committee: RINX PAC · FEC ID: **C00950824** · https://www.fec.gov/data/committee/C00950824/