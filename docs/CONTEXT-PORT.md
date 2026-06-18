# RINX — Context port for new sessions

**Generated:** 2026-06-14 (handoff — Task 12 shipped; Anedot webhook stub + Zapier exploration PR #57)
**Repo:** `C:\dev\rinx`  
**Grok session ID:** `019ec48a-d8d7-79a0-b3cd-4fe3153ba78d` — see `infra/SESSION-LATEST.json` · `SESSION-RETURN.md`  
**Use:** Paste the [bootstrap prompt](#bootstrap-prompt-for-new-session) into a fresh Grok/Cursor session, or attach this file.

---

## Bootstrap prompt for new session

```
You are continuing work on RINX PAC (rinx.win). Read these first:
- C:\dev\rinx\infra\SESSION-LATEST.json (Grok session 019ec48a-d8d7-79a0-b3cd-4fe3153ba78d + Anedot/Zapier open work)
- C:\dev\rinx\infra\LATEST-STATUS.json (machine-readable current step — v1.30.0; continuityMode)
- C:\dev\rinx\docs\ANEDOT-ZAPIER-EXPLORATION.md (ten Zapier use cases; programmatic page/embed answer)
- C:\dev\rinx\docs\PRINCIPAL-AND-HITL.md (Principal / HITL / CoG — bidirectional with corporate migration plan)
- C:\dev\rinx\docs\handoff\CORPORATE-AWS-PHASE3-HANDOFF.md (AWS satellite migration — WAIT for Malibu Phase 2)
- C:\dev\rinx\infra\COG-RUNBOOK.md (principal dead / unreachable — read if continuityMode active)
- C:\dev\rinx\infra\SWARM-ORCHESTRATOR-CONTRACT.md (Grok swarm machine plane)
- C:\dev\rinx\docs\CONTEXT-PORT.md (this handoff)
- C:\dev\rinx\docs\superpowers\plans\2026-06-14-1a-agency-pinball-loop.md (active www UX plan)
- C:\dev\rinx\docs\superpowers\specs\2026-06-14-1a-agency-pinball-loop-design.md (1A Agency design)
- C:\dev\rinx\docs\superpowers\specs\2026-06-14-operator-doctrine-design.md (operator vs legacy gradient)
- C:\dev\rinx\.grok\skills\rinx-pac\SKILL.md
- C:\dev\rinx\.grok\rules\agency-console.md

Rules:
- nocoDB is PAUSED until PR-14.2 design sign-off. Do not provision or iterate staff.rinx.win UX.
- www product frame: **1A Agency Console** — dual gradient: operator (FIND·FIX·FINISH·STACK) vs legacy supporter (CONTRIBUTE).
- PR-1A-1 through PR-1A-2d DONE on www. **Task 12 paywall + supporter session SHIPPED** (PR-12a/b/c). Current eng step: **Task 13 metrics + failure loop**. Parallel: **PR-17 donor ingest** (Anedot webhook validation stub live).
- **Anedot:** POST/GET/HEAD https://api.rinx.win/v1/ingest/anedot/webhook (stub). Secret SM `rinx-anedot-webhook`. www = link-only to secure.anedot.com/rinx/donate-1. **Zapier cannot create action pages.** Agent can wire www links/embeds after human creates page in Anedot. PR #57 open: docs/anedot-zapier-exploration.
- **Violence continuity COG SHIPPED** — API `/v1/internal/cog/*`, dead-man heartbeat, minimum-sufficient holder resolver, Merkle trace. If principal unreachable: activate continuity → swarm runs machine plane → humans only for KYC gates.
- Public www: staff hostnames obfuscated on crawl path; donor API via same-origin /api proxy; 429 retry in targeting-engine.js.
- ARM review primary: ops.rinx.win → ARM Review (bulk apply → commit). Break-glass: review-arm-job.ps1 + rinx/staff-api-key.
- Home badge = server truth only: COUNT where review_status=unreviewed AND status=pending_review AND segment_count > 0.
- Donor ARM: optional geography (counties/precincts); Q2 = geo must cover every strike-list CD. Client toast: "Geo must incl ≥1 county per district".
- Public geo meta: GET /v1/public/arm/meta (www also ships data/nc-counties-by-cd.json fallback).
- Battle map boot: lazy-bundles asset version must match RINX_TARGETING_ENGINE_V; map init must not fail if targeting engine load fails.
- Public map overlay: GET api.rinx.win/v1/public/map-state (www proxies /api/v1/public/map-state).
- Nuclear clear: POST /v1/staff/public-input/clear-all (typed "Delete All Public Input", auto-backup). Restore: POST .../restore.
- Studio saved segments: Aurora rinx_segment_definitions (not localStorage). One-time localStorage migration on first load.
- Rollback snapshots: scripts/snapshot-live-state.ps1 → infra/snapshots/
- Studio: ops.rinx.win (CF Pages production + Access). Engine: api.rinx.win. Never voter PII on public site.
- API deploy: scripts/codebuild-push-targeting-api.ps1 (no local Docker). Then ECS force-new-deployment.
- AWS account 100002491542, us-east-1. Run commands yourself; don't tell the user what to run.
- After doc edits: pwsh C:\dev\rinx\scripts\publish-ops-docs.ps1
```

---

## 1. What RINX is

RINX PAC (`www.rinx.win`) is an **independent expenditure console** for America First primary accountability. The public experience follows a three-step workflow:

| Step | User action | Platform response |
|------|-------------|-------------------|
| **FIND** | Select opponents from Most Wanted or hero CTA | Strike list + FIX MAP focus |
| **FIX** | ARM STRIKE on chosen districts | Live or demo outreach segments |
| **FINISH** | Review sector brief after ARM | Shareable intel packet; optional field-ops CSV |

**Supporting surfaces:** FIX MAP (personal strike districts) · Impact simulator · Donate rail (FEC-compliant) · Methodology and endorsements for transparency.

**Campaign horizon:** 2028 GOP primaries (Campaign 1). See `docs/CAMPAIGN-MODES.md`.

**Stack:** Cloudflare Pages (`www`, `ops`); FastAPI on ECS (`api.rinx.win`); Aurora PostgreSQL; North Carolina voter data in S3.

---

## 2. Where we are (2026-06-14)

| Item | Status |
|------|--------|
| **Last completed (docs)** | **Anedot + Zapier exploration** — `docs/ANEDOT-ZAPIER-EXPLORATION.md` · PR [#57](https://github.com/mlmarkland/rinx-engine/pull/57) |
| **Last completed (api)** | **Anedot webhook validation stub** — `/v1/ingest/anedot/webhook` + SM `rinx-anedot-webhook` |
| **Last completed (www)** | **Task 12** — PR-12a/b/c supporter session + paywall; asset `20260614-1a-14` |
| **Also on www** | PR-1A-1…2d · COG shipped · PR-21a geo · PR-22c WAF |
| **Live deploy** | www asset `20260614-1a-14` · CF preview `f758442a` |
| **continuityMode** | `standby` (see `LATEST-STATUS.json`; S3 mirror `ops/cog/state.json`) |
| **Current eng step** | **Task 13** — metrics + failure loop |
| **Next** | Merge PR #57 · PR-17 full ingest · optional `anedot-pages.json` manifest |
| **Parallel** | PR-17 donor ingest · PR-16.5 crowd overlay (principal) |
| **Paused** | PR-14.2 nocoDB staff UX |
| **Grok session** | `019ec48a-d8d7-79a0-b3cd-4fe3153ba78d` → `infra/SESSION-LATEST.json` |

**Authoritative status:** `infra/LATEST-STATUS.json` (v1.30.0)

### 1A Agency Console — shipped slices

| PR | What |
|----|------|
| PR-1A-1 | Loop skeleton, plunger, FIND kinetic FX, attention timing, A/B cohorts |
| PR-1A-2 | Sector Brief / Shooter Card / IE Receipt; intel packet; ops CSV demoted |
| PR-1A-4 | `agency-sort.js` dual gradient; operator vs legacy gates and copy |
| PR-1A-3 | FIX\|EFFECT toggle; STACK converging-fire banner; post-FINISH prompt |
| PR-1A-2b | `finish_view/share/save/print` + `operator_finish_share`; canvas shooter share; operator finish weights |
| PR-1A-2c | `agency-finish-video.js` enqueue stub; disabled WATCH RECAP; sessionStorage session |
| PR-1A-2d | `scripts/test-www-flows.mjs` Playwright audit; modal 50px touch; FINISH `job.strikeList`; ARM empty-target hint |

**Verify:** `node scripts/test-www-flows.mjs` · `node scripts/test-agency-loop.mjs` · `node scripts/smoke-www-proxy.mjs` · `node scripts/test-map-boot.mjs`

**Rollback snapshot:** `infra/snapshots/pr-16-pre-deploy-2026-06-12T015516`

---

## 3. Anedot + Zapier (2026-06-14)

**Exploration doc:** `docs/ANEDOT-ZAPIER-EXPLORATION.md` · **PR:** [#57](https://github.com/mlmarkland/rinx-engine/pull/57)

| Piece | State |
|-------|-------|
| **Webhook URL (give Anedot dashboard)** | `https://api.rinx.win/v1/ingest/anedot/webhook` |
| **Handler** | `services/targeting-api/anedot_webhook.py` — `validation_stub` until PR-17 |
| **Secret** | AWS SM `rinx-anedot-webhook` (JSON key `rinx-anedot-webhook`); ECS env `RINX_ANEDOT_WEBHOOK_SECRET_ID` |
| **www donate** | Link-only → `https://secure.anedot.com/rinx/donate-1` (+ amount/recurring query params) |
| **Patron verify (interim)** | Anedot return `?donated=1` → `js/supporter-session.js` → `POST /v1/public/supporter/verify` |
| **Zapier** | Triggers only (donation, refund, submission). Ten staff/interim use cases in exploration doc. |
| **Programmatic action pages** | **No** — `anedot_owner` human creates pages in Anedot UI |
| **Programmatic www wiring** | **Yes** — agent PR for links/embeds after human provides slug or embed snippet |

**Verify:**

```powershell
curl -s https://api.rinx.win/v1/ingest/anedot/webhook
curl -sI https://api.rinx.win/v1/ingest/anedot/webhook
cd C:\dev\rinx\services\targeting-api && python -m unittest test_anedot_webhook.py
```

**COG:** `anedot_owner` gate — agents must not impersonate Anedot account owner (`infra/cog-gate-catalog.json`).

---

## 4. PR-22c — WAF + rate limits (shipped 2026-06-13)

**Spec:** `docs/PR-22-infra-hardening.md` §22c

| Layer | What shipped |
|-------|----------------|
| **CF edge** | Zone rule: 3 req / 10s burst on `POST */v1/cluster/run` (www + api hostnames). CF Free = max 1 rule, 10s window. |
| **Origin** | `rate_limit.py` middleware in `main.py`; in-memory per-IP caps on cluster/run + staff routes |
| **ALB** | `idle_timeout=120` (terraform + CLI) |
| **www client** | `targeting-engine.js` — 429 retry + toast |

**Provision:** `scripts/provision-api-waf-rate-limits.ps1` · config `infra/api-waf-config.json`

**Deploy API:** `scripts/codebuild-push-targeting-api.ps1` (no local Docker)

**Tests:** `test_rate_limit.py`

---

## 5. PR-20d — saved segment definitions (shipped 2026-06-14)

**Spec:** `docs/PR-20-segment-studio.md`

| Piece | What shipped |
|-------|----------------|
| **DB** | `staff_ops.rinx_segment_definitions` + migration `014_segment_definitions_preview.sql` (`last_preview_count`) |
| **API** | CRUD `/v1/staff/segments/definitions`; `GET /v1/staff/segments/exports/recent`; `link_export_to_definition`; `run_pull(definition_id=...)` |
| **Studio** | `storage.ts` → API-backed; one-time localStorage migration; `pullLabel` in `filter_json` |
| **Tests** | `test_pr20d_segment_definitions.py` |

**Migration apply:** `scripts/apply-segment-definitions-migration.ps1` (single-statement ALTER — RDS Data API rejects multistatement)

---

## 6. PR-21a — donor ARM geography (shipped)

**Spec:** `docs/PR-21a-arm-geo-scope.md`

| Slice | What shipped |
|-------|----------------|
| **21a-1** | Precinct rollup (`precinct_features.py`), `arm_geo.py`, geography on `POST /v1/cluster/run` |
| **21a-2** | Adaptive propensity floor (`minPrimaryPropensity: null`), relative hit overlay, `hitRatingMode` |
| **21a-3** | County-first segment payload: `geography.counties`, `geography.topPrecincts` (max 5) |
| **21a-4** | `GET /v1/public/arm/meta` + static `data/nc-counties-by-cd.json` |
| **21a-5** | www **Narrow geography** panel, `localStorage.rinxArmGeography`, payload wiring |
| **21a-6** | Explain panel polish, ops HitMode column, `methodology.html#targeting-engine` |

### Donor UX (www)

- Collapsed **Narrow geography (optional)** — CD chips (read-only), county multi-select, `COUNTY|PRECINCT` textarea
- Live ARM sends `minPrimaryPropensity: null` (adaptive floor); donor copy: *optimized for district density* (no numeric floor)
- Q2 binding: geography must include ≥1 county per strike-list district — client blocks before API; toast: `Geo must incl ≥1 county per district (missing NC-11).`
- Invalid geo / API 400 → clear toast; **no demo fallback** (stress-hardening fix)
- Asset cache version: `20260613-pr22c-429` — **must match** across `lazy-bundles.js`, `index.html`, `RINX_TARGETING_ENGINE_V`

### Stress / regression scripts

```powershell
node C:\dev\rinx\scripts\stress-arm-geo.mjs          # live API matrix
node C:\dev\rinx\scripts\test-targeting-geo-logic.mjs # client geo prune/validate
cd C:\dev\rinx\services\targeting-api && python -m unittest test_pr21a_arm_geo.py test_pr16_staff_ops.py test_rate_limit.py test_pr20d_segment_definitions.py
```

---

## 7. PR-16 polish — staff map commit (reference)

### Studio ARM Review (`ops.rinx.win`)

| Feature | Behavior |
|---------|----------|
| **Bulk review** | Per-row Approve/Reject → **Apply decisions** |
| **Bulk commit** | **Commit (N)** → merged public overlay |
| **Home badge** | `GET /v1/staff/jobs/queue-summary` — server truth only |
| **Nuclear clear** | Typed `Delete All Public Input` + auto-backup |
| **Restore** | From `overlay_key=public_backup` |

**Migrations:** `010_map_overlay.sql` · `011_public_input_backup.sql`

### www map (`district-map.js` + `lazy-bundles.js`)

- Battle cards / seat-at-risk: green `#22c55e`; strike list: gold `#fbbf24`
- Segment overlay: red incumbent / burnt orange challenger
- **Boot fix (2026-06-13):** `rinxFinishBattleMapBoot` no longer fails map when targeting-engine version mismatches; versions synced in `lazy-bundles.js`

---

## 8. Three staff surfaces

```
A. Workflow cockpit — staff.rinx.win/nocodb (PAUSED)
B. Segment Studio — ops.rinx.win (LIVE) — Segment wizard + ARM Review + saved segments
C. API / CLI — api.rinx.win, scripts (break-glass)
```

---

## 9. AWS quick reference

| Resource | Value |
|----------|-------|
| Account / region | `100002491542` / `us-east-1` |
| Aurora cluster | `rinx-voter-data-1` |
| ECS cluster / service | `rinx-staging-cluster` / `rinx-staging-targeting-api` |
| ECR | `100002491542.dkr.ecr.us-east-1.amazonaws.com/rinx-targeting-api` |
| CF Pages | `rinx-win-main` (www) · `rinx-ops-main` (ops, branch **production**) |
| ALB idle timeout | 120s |
| WAF | CF zone rule 3/10s on POST cluster/run |

---

## 10. Staff / public API (key endpoints)

| Endpoint | Purpose |
|----------|---------|
| `POST/GET/HEAD /v1/ingest/anedot/webhook` | Anedot webhook (validation stub; PR-17 full ingest) |
| `GET /v1/public/arm/meta` | Donor county/CD picker |
| `POST /v1/cluster/run` | Donor ARM (optional `geography`) |
| `GET /v1/cluster/run/{id}` | Poll job + segments |
| `GET /v1/public/map-state` | Committed map overlay |
| `GET /v1/staff/jobs/queue-summary` | Home badge |
| `POST /v1/staff/jobs/bulk-review` | Bulk apply decisions |
| `POST /v1/staff/jobs/bulk-commit` | Merged public overlay commit |
| `GET/POST/PUT/DELETE` | `/v1/staff/segments/definitions` | Saved segment definitions (PR-20d) |
| `GET` | `/v1/staff/segments/exports/recent` | Recent exports for Studio sidebar (PR-20d) |

**CLI:** `scripts/review-arm-job.ps1`

---

## 11. Deploy runbook

```powershell
# API (no local Docker — CodeBuild pushes ECR image)
pwsh C:\dev\rinx\scripts\codebuild-push-targeting-api.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1

# www
node C:\dev\rinx\scripts\build-deploy.mjs
node C:\dev\rinx\scripts\deploy-cloudflare.mjs --www

# ops (if Studio changed)
node C:\dev\rinx\scripts\build-ops-studio.mjs
node C:\dev\rinx\scripts\deploy-cloudflare.mjs --ops

# docs mirror
pwsh C:\dev\rinx\scripts\publish-ops-docs.ps1
```

**Verify:**

```powershell
curl https://api.rinx.win/v1/public/arm/meta
curl https://api.rinx.win/v1/health
curl -H "X-RINX-STAFF-KEY: $key" https://api.rinx.win/v1/staff/jobs/queue-summary
node C:\dev\rinx\scripts\smoke-www-proxy.mjs
node C:\dev\rinx\scripts\stress-arm-geo.mjs
cd C:\dev\rinx\services\targeting-api && python -m unittest test_pr21a_arm_geo.py test_pr16_staff_ops.py test_rate_limit.py test_pr20d_segment_definitions.py
```

---

## 12. Key code paths

| Path | Purpose |
|------|---------|
| `js/agency-sort.js` | Operator vs legacy self-sort; role persistence; inference stub |
| `js/agency-ab.js` | A/B cohorts; role-weighted FINISH pick; `trackFinish` metrics |
| `js/agency-finish.js` | FINISH variants; canvas shooter share; intel packet |
| `js/agency-effect-map.js` | FIX\|EFFECT toggle; STACK banner; post-FINISH prompt |
| `js/agency-loop.js` | FIND → FIX → FINISH → STACK beat machine |
| `js/targeting-engine.js` | Donor ARM UI, geo panel, ops export, 429 retry |
| `js/lazy-bundles.js` | Deferred map + targeting bundle loader (`RINX_ASSET_V`) |
| `js/district-map.js` | Battle map overlays; `setFixMapMode` / `setEffectMapMode` |
| `services/targeting-api/rate_limit.py` | Origin rate-limit middleware (PR-22c) |
| `services/targeting-api/staff_ops.py` | Definitions CRUD, recent exports (PR-20d) |
| `services/targeting-api/arm_geo.py` | Geography validation (Q2) |
| `services/targeting-api/anedot_webhook.py` | Anedot webhook validation stub |
| `services/targeting-api/arm_meta.py` | Public arm meta |
| `services/targeting-api/precinct_features.py` | Precinct rollup SQL |
| `services/targeting-api/cluster.py` | Adaptive floor, segment geography |
| `services/staff-studio/src/lib/storage.ts` | Studio persistence → API (PR-20d) |
| `data/nc-counties-by-cd.json` | www static geo fallback |
| `infra/api-waf-config.json` | CF WAF rate-limit rule config |
| `scripts/codebuild-push-targeting-api.ps1` | API deploy (CodeBuild → ECR) |
| `scripts/provision-api-waf-rate-limits.ps1` | WAF provision |
| `scripts/smoke-www-proxy.mjs` | www same-origin /api proxy smoke |

---

## 13. Infra hardening backlog (advisory — not yet implemented)

From 2026-06-13 infra review. Spec: `docs/PR-22-infra-hardening.md` (22d–22g).

| Priority | Item | Notes |
|----------|------|-------|
| **High** | Public `admin.html` | Hardcoded password `rinx2026` — remove or gate |
| **High** | ECS task role | Missing `s3:DeleteObject` (segment export cleanup) |
| **High** | Shared staff API key | All CF Access users share one key — rotate + per-user in PR-22d |
| **Medium** | `api.rinx.win` direct | Orange-cloud reachable without www proxy — WAF helps; consider further lockdown |
| **Medium** | In-memory rate limits | Per-task only; sustained abuse needs shared store or stricter CF rules |
| **Planned** | PR-22d | Secrets rotation SOP (staff-api-key, CF deploy token) |
| **Planned** | PR-22e–22g | IAM least privilege, audit trail, Aurora SG review |

---

## 14. Violence continuity (COG) — principal unreachable

**Spec:** `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md` (shipped 2026-06-16)

If the principal is dead or unreachable 72h+, the machine plane keeps running. Humans are paged only for KYC gates machines cannot cross (FEC sign, Anedot owner, AWS root, etc.).

| Artifact | Path |
|----------|------|
| Runbook | `infra/COG-RUNBOOK.md` |
| Swarm contract | `infra/SWARM-ORCHESTRATOR-CONTRACT.md` |
| Gate catalog | `infra/cog-gate-catalog.json` |
| Policy (dead-man, alerts) | `infra/cog-policy.json` |
| Holder registry template | `infra/cog-holder-registry.template.json` → SM `rinx/cog-registry` |
| State (runtime) | `infra/cog-state.json` + S3 `ops/cog/state.json` |
| Merkle trace | `infra/cog-trace/` + S3 `ops/cog/trace/` |

**Activate:** `node scripts/cog-activate-continuity.mjs` or dead-man (3× missed daily heartbeat).  
**While alive:** cron `node scripts/cog-heartbeat.mjs` daily.  
**Resolve gate:** `POST /v1/internal/cog/resolve` with `X-RINX-Continuity-Mode: active`.  
**Tests:** `node scripts/continuity-smoke.mjs` · `python -m unittest test_cog_resolver.py`

---

## 15. What NOT to do

- Do not re-provision nocoDB without PR-14.2 sign-off
- Do not use client-only dismiss as badge truth
- Do not expose voter PII on www
- Do not let `lazy-bundles.js` and `targeting-engine.js` asset versions drift (breaks map boot)
- Do not demo-fallback on geography validation errors (400)
- Do not use local Docker for API deploy — use `codebuild-push-targeting-api.ps1`
- Do not store Studio saved segments in localStorage (PR-20d migrated to Aurora)

---

## 16. Document index

| Path | Contents |
|------|----------|
| `SESSION-RETURN.md` | One-page Grok session resume (session ID) |
| `infra/SESSION-LATEST.json` | Machine-readable session capture + Anedot open work |
| `docs/CONTEXT-PORT.md` | This handoff |
| `docs/ANEDOT-ZAPIER-EXPLORATION.md` | Zapier use cases; programmatic page/embed feasibility |
| `infra/LATEST-STATUS.json` | Current/next step + continuityMode (JSON v1.30.0) |
| `infra/COG-RUNBOOK.md` | Principal unreachable / violence continuity playbook |
| `infra/SWARM-ORCHESTRATOR-CONTRACT.md` | Grok swarm machine-plane contract |
| `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md` | COG design spec (shipped) |
| `docs/superpowers/plans/2026-06-14-1a-agency-pinball-loop.md` | 1A implementation plan |
| `docs/superpowers/specs/2026-06-14-operator-doctrine-design.md` | Operator vs legacy doctrine |
| `.grok/rules/agency-console.md` | 1A dual-gradient agent rules |
| `docs/PR-20-segment-studio.md` | Studio + saved segments spec |
| `docs/PR-22-infra-hardening.md` | WAF, Access, secrets backlog |
| `docs/PR-21a-arm-geo-scope.md` | Donor ARM geo spec (shipped) |
| `docs/PR-16-studio-hitl.md` | ARM Review spec |
| `infra/ARCHITECTURE-AND-OPS.md` | Ops bible |
| `services/targeting-api/README.md` | API endpoint table |
| `.grok/skills/rinx-pac/SKILL.md` | Session bootstrap skill |

**S3 mirror:** `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/`

---

## 17. Session recovery checklist

1. Read `infra/SESSION-LATEST.json` (Grok session `019ec48a-d8d7-79a0-b3cd-4fe3153ba78d`) or `SESSION-RETURN.md`
2. Read `infra/LATEST-STATUS.json` → `sessionRecovery.bootstrapOrder`
3. Run `/rinx-pac` or paste bootstrap prompt above
4. Verify queue: `GET /v1/staff/jobs/queue-summary` — expect **0** unless real donor ARM pending
5. Verify Anedot webhook: `curl -s https://api.rinx.win/v1/ingest/anedot/webhook` + `python -m unittest test_anedot_webhook.py`
6. Verify www flows: `node scripts/test-www-flows.mjs` (Playwright — modal, map, ARM→FINISH, mobile, legacy)
7. Verify www proxy: `node scripts/smoke-www-proxy.mjs`
8. Verify supporter session: `node scripts/test-supporter-session-api.mjs`
9. Verify ARM geo: `node scripts/stress-arm-geo.mjs` + `node scripts/test-targeting-geo-logic.mjs`
10. Agency loop: `node scripts/test-agency-loop.mjs`
11. Current step per `LATEST-STATUS.json`: **Task 13 metrics**; parallel PR-17 / PR-16.5; open PR [#57](https://github.com/mlmarkland/rinx-engine/pull/57)
12. Continuity smoke: `node scripts/continuity-smoke.mjs` + `python -m unittest test_cog_resolver.py` in `services/targeting-api`
13. API deploy path: `codebuild-push-targeting-api.ps1` (not local Docker)

**S3 mirror:** run `publish-ops-docs.ps1` after any handoff edit.

---

*Update this file at major handoffs. Bump `infra/LATEST-STATUS.json` and run `publish-ops-docs.ps1` in the same session.*