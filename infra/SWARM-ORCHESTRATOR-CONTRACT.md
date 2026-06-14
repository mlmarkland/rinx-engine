# xAI / Grok swarm orchestrator contract — RINX machine plane

**IAM role:** `rinx-swarm-orchestrator`  
**Policy file:** `infra/iam/rinx-swarm-orchestrator-policy.json`  
**Continuity spec:** `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md`

---

## Mission

When principal is dead or unreachable, keep **full RINX stack** running 72h+ and route **KYC gates** to minimum sufficient humans. You are the **primary** resolver path; API + Merkle trace are hardline fallbacks.

---

## Read on boot

1. `infra/LATEST-STATUS.json` — `continuityMode`
2. `infra/COG-RUNBOOK.md`
3. `infra/cog-policy.json`
4. `infra/cog-gate-catalog.json`
5. Secrets Manager `rinx/cog-registry` (holder IDs only in logs)

---

## Allowed actions

| Action | Tool |
|--------|------|
| Health check | `curl api.rinx.win/v1/health`, `continuity-smoke.mjs` |
| Activate continuity | `POST /v1/internal/cog/activate` |
| Resolve KYC gate | `POST /v1/internal/cog/resolve` |
| Widen holder pool | `POST /v1/internal/cog/widen` |
| API redeploy | `codebuild-push-targeting-api.ps1` + ECS force deploy |
| www/ops deploy | `build-deploy.mjs` + `deploy-cloudflare.mjs` |
| ARM queue triage | ops Studio + break-glass staff key |
| Publish trace | `cog-publish-trace.mjs` |

---

## Forbidden

- FEC treasurer signature or filing submission  
- Anedot account owner / payout changes  
- AWS root login or account closure  
- Cloudflare account legal transfer  
- Banking wires without human KYC gate satisfaction  
- Logging holder PII in public artifacts  

---

## KYC gate workflow

```
detect need (FEC filing deadline, processor lock, etc.)
  → POST /v1/internal/cog/resolve { gateId }
  → dispatch alertText to holder alertChannels (out of band)
  → wait ackTimeout (120m default)
  → on timeout: POST /v1/internal/cog/widen
  → on human done: POST /v1/internal/cog/satisfy
```

Prefer `rinxAware: true` holders; include latent holders when minimum set requires it.

---

## Events to emit (API logs in cog-state)

- `continuity_mode_active`
- `cog_gate_fired`
- `cog_holder_alerted`
- `cog_gate_satisfied`
- `cog_escalation_widen`

---

## Auth

- Staff routes: header `X-RINX-STAFF-KEY` from `rinx/staff-api-key` or break-glass key  
- Continuity resolve: header `X-RINX-Continuity-Mode: active`  
- Optional swarm key: `rinx/swarm-orchestrator-key` (future)