# RINX COG runbook — principal unreachable / violence continuity

**FEC:** RINX PAC · C00950824  
**Spec:** `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md`  
**Principal / HITL:** `docs/PRINCIPAL-AND-HITL.md` (bidirectional with corporate `CORPORATE-AWS-MIGRATION-PLAN.md`)  
**When to use:** Principal dead or unreachable 72h+. Machine plane must keep running.

---

## 0. Bootstrap order (read first)

1. `docs/PRINCIPAL-AND-HITL.md` — who may grant HITL (default vs partial vs full CoG)
2. `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/LATEST-STATUS.json`
3. `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/COG-RUNBOOK.md` (this file)
4. `s3://rinx-s3-nc-vote-data-bucket-1/ops/cog/state.json`
5. `infra/SWARM-ORCHESTRATOR-CONTRACT.md`
6. `docs/CONTEXT-PORT.md`

---

## 1. Activate continuity mode

```bash
# API (staff key required)
curl -X POST https://api.rinx.win/v1/internal/cog/activate \
  -H "X-RINX-STAFF-KEY: $RINX_STAFF_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"actor":"swarm-orchestrator","reason":"principal_unreachable"}'

# Or CLI
node scripts/cog-activate-continuity.mjs --actor swarm-orchestrator --reason principal_unreachable
```

Sets `continuityMode: active`. Break-glass staff key TTL applies (72h default).

Dead-man auto-activate: if principal heartbeat misses 3× interval (24h default), mode activates without human.

---

## 2. Machine plane — keep running (72h+ checklist)

Run in order; **do not stop** if a KYC gate fires — only the gated action pauses.

```bash
curl -sf https://api.rinx.win/v1/health
curl -sf https://www.rinx.win/api/v1/public/map-state
node scripts/smoke-www-proxy.mjs
node scripts/continuity-smoke.mjs
```

| Surface | Command |
|---------|---------|
| API redeploy | `pwsh scripts/codebuild-push-targeting-api.ps1` then ECS force-new-deployment |
| www deploy | `node scripts/build-deploy.mjs && node scripts/deploy-cloudflare.mjs --www` |
| ops deploy | `node scripts/build-ops-studio.mjs && node scripts/deploy-cloudflare.mjs --ops` |
| ARM Review commit | ops.rinx.win — break-glass staff key |
| Ingest | existing S3→Aurora scripts per ARCHITECTURE-AND-OPS.md |

---

## 3. Grok / xAI swarm orchestrator

Read `infra/SWARM-ORCHESTRATOR-CONTRACT.md`. Swarm uses IAM role `rinx-swarm-orchestrator` (policy in `infra/iam/rinx-swarm-orchestrator-policy.json`).

Swarm **must not**: FEC treasurer sign, Anedot owner actions, AWS root, impersonate humans.

Swarm **must**: monitor health, redeploy, triage ARM queue, fire KYC gates, page minimum sufficient humans.

---

## 4. KYC gate — page minimum sufficient humans

```bash
curl -X POST https://api.rinx.win/v1/internal/cog/resolve \
  -H "X-RINX-STAFF-KEY: $RINX_STAFF_API_KEY" \
  -H "X-RINX-Continuity-Mode: active" \
  -H "Content-Type: application/json" \
  -d '{"gateId":"fec_treasurer_sign"}'
```

Returns `holderIds` (opaque), `alertText` (no RINX strike vocabulary for latent holders).

On timeout → widen:

```bash
curl -X POST https://api.rinx.win/v1/internal/cog/widen \
  -H "X-RINX-STAFF-KEY: $RINX_STAFF_API_KEY" \
  -d '{"gateId":"fec_treasurer_sign","attemptId":"<from-resolve>"}'
```

On human complete → satisfy:

```bash
curl -X POST https://api.rinx.win/v1/internal/cog/satisfy \
  -H "X-RINX-STAFF-KEY: $RINX_STAFF_API_KEY" \
  -d '{"gateId":"fec_treasurer_sign","attemptId":"...","holderId":"H-...","actor":"human-name"}'
```

Gate catalog: `infra/cog-gate-catalog.json`. Holder pool: Secrets Manager `rinx/cog-registry` (never in git).

---

## 5. Hardline fallback B — Merkle trace

If API up but registry SM corrupt:

```bash
node scripts/cog-publish-trace.mjs
curl https://api.rinx.win/v1/internal/cog/trace/verify
```

Trace lives: `s3://rinx-s3-nc-vote-data-bucket-1/ops/cog/trace/trace-latest.json`

---

## 6. Principal heartbeat (while alive)

```bash
node scripts/cog-heartbeat.mjs
# cron: daily
```

---

## 7. Offline setup (principal — once)

1. Copy `infra/cog-holder-registry.template.json` → populate holders → store as `rinx/cog-registry` in Secrets Manager  
2. Include latent holders (`rinxAware: false`) with real alert channels  
3. Set `RINX_STAFF_API_KEY` break-glass rotation policy  
4. Publish Merkle trace: `node scripts/cog-publish-trace.mjs`  
5. Tabletop: activate continuity, resolve each gate, run machine checklist  

---

## 8. Return to standby

Only when KYC bucket stable and human treasurer confirms:

```bash
curl -X POST https://api.rinx.win/v1/internal/cog/standby \
  -H "X-RINX-STAFF-KEY: $RINX_STAFF_API_KEY" \
  -d '{"actor":"successor-or-counsel"}'
```