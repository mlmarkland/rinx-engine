# PR-22 — Infrastructure hardening

**Status:** In progress — **22b + 22c shipped**, **22d next**  
**Owner:** eng  
**Depends on:** PR-21b COI slice (shipped), PR-16 HITL (shipped)  
**Replaces:** Shared-password / open-proxy patterns on staff surfaces

## Problem

**Ops (addressed by 22b):** `ops.rinx.win` now requires Cloudflare Access (`*@rinx.win` + named contractors). Temp password gate (22a) retired.

**API (22c target):** `api.rinx.win` is orange-cloud proxied to ALB → ECS. Donor `POST /v1/cluster/run` and staff `/v1/staff/*` are reachable without identity beyond the staff API key. Abuse vectors: Aurora cost/DoS via repeated ARM runs, staff-key brute force, segment preview/pull spam.

Machine secrets (staff API key, Aurora creds) are not in the browser bundle; edge rate limits complement Access on ops.

## PR-22 sub-PRs

| ID | Title | Status | Notes |
|----|-------|--------|-------|
| **22a** | Temp ops password gate | **Retired** | Removed 2026-06-12 after PR-22b verified |
| **22b** | Cloudflare Access on ops | **Shipped** | App `RINX Ops Studio` on `ops.rinx.win`; allow `*@rinx.win` |
| **22c** | WAF + rate limits | **Shipped** | CF edge burst cap + origin middleware + ALB idle 120s |
| **22d** | Secrets rotation SOP | Planned | staff-api-key, gate secret, CF deploy token — calendar + runbook |
| **22e** | ECS/IAM least privilege | Planned | Task role scoped to RDS Data API + S3 prefix + SM read list |
| **22f** | Audit trail expansion | Planned | `staff_ops` commit audit + gate login events (no PII) |
| **22g** | Aurora network hardening | Planned | SG review, no public RDS, break-glass tunnel only |
| **22h** | Remove temp gate | **Done** | Pages secrets deleted; modal + ops-gate.js removed |

## PR-22a — Temp ops password gate (shipped)

### Behavior

- Password verified **server-side** in Pages worker (`ops-gate.js`) — never embedded in JS bundle.
- HttpOnly `rinx_ops_gate` cookie (HMAC-SHA256, 12h TTL).
- All `/api/*` routes (except `/api/auth/*`) return 401 until gate passes.
- React modal blocks UI until `/api/auth/status` reports `authenticated: true`.

### Secrets (Cloudflare Pages production)

| Secret | Source |
|--------|--------|
| `RINX_OPS_GATE_PASSWORD` | Suffix of `rinx/staff-end-user-vault` → `staff-end-user-vault` |
| `RINX_OPS_GATE_SECRET` | Random 32-byte base64 (cookie signing) |

```powershell
pwsh scripts/set-ops-gate-secrets.ps1
node scripts/build-ops-studio.mjs
node scripts/deploy-cloudflare.mjs --ops
```

### Files

- `services/staff-studio/ops-gate.js`
- `services/staff-studio/_worker.js`
- `services/staff-studio/functions/api/[[path]].js`
- `services/staff-studio/src/components/OpsGateModal.tsx`
- `scripts/set-ops-gate-secrets.ps1`

### Exit criteria (22a)

- [x] Unauthenticated `/api/v1/staff/*` via ops proxy → 401
- [x] Modal required before Studio loads
- [x] Password not in client bundle
- [ ] Documented in staff vault entry (sync script follow-up)

## PR-22b — Cloudflare Access (in progress)

### Prerequisite (one-time, dashboard)

Cloudflare API returns `access.api.error.not_enabled` until Zero Trust is onboarded:

1. [dash.cloudflare.com](https://dash.cloudflare.com/) → **Zero Trust**
2. Create team (e.g. `rinx`) · choose **Zero Trust Free** plan
3. Re-run provision script below

API token needs **Access: Apps and Policies → Edit** (Pages-only tokens are insufficient for org setup).

### Provision

Config: `infra/ops-access-config.json` (`emailDomains`: `rinx.win`, optional `allowEmails` for contractors)

```powershell
pwsh scripts/provision-ops-cloudflare-access.ps1
```

Creates/updates self-hosted Access app for `ops.rinx.win` with allow policy (email domain + named emails).

### Worker integration (shipped)

- `Cf-Access-Authenticated-User-Email` bypasses PR-22a password gate
- `/api/auth/status` returns `accessAuthenticated` + `accessEmail`
- `staffEmail` in Studio set from Access header for audit attribution

### Retire PR-22a (after Access verified)

```powershell
pwsh scripts/remove-ops-gate-secrets.ps1
node scripts/build-ops-studio.mjs
node scripts/deploy-cloudflare.mjs --ops
```

### Exit criteria

- [ ] Zero Trust enabled on CF account `19401f344bd7b7e878db90b2f36f9923`
- [ ] Access app live on `ops.rinx.win` (redirect to `*.cloudflareaccess.com`)
- [ ] Staff email login works; `Cf-Access-Authenticated-User-Email` present in worker
- [ ] Temp gate secrets removed from Pages

## PR-22c — Edge + API abuse controls (shipped 2026-06-13)

**Goal:** Stop unauthenticated or excessive traffic from burning Aurora/ECS or probing staff paths — without blocking legitimate donor ARM or Access-gated Studio use.

| Surface | Control | Rationale |
|---------|---------|-----------|
| `api.rinx.win` + `www` | CF WAF rate limit on `POST` cluster/run | Burst cap at edge (CF Free: 3 req / 10s / IP) |
| `api.rinx.win` | Origin middleware on `/v1/staff/*` | 30 req / min / IP — staff-key still required (401 without key) |
| `api.rinx.win` | Origin middleware on `POST /v1/cluster/run` | Sustained cap 10 req / 5 min / IP (defense in depth) |
| ECS / ALB | `idle_timeout = 120` | Matches ARM poll window (~120s); avoids 502 mid-job |

**CF Free plan constraints:** Only **1** `http_ratelimit` rule; period and mitigation timeout fixed at **10s**. Sustained abuse caps live at origin (`services/targeting-api/rate_limit.py`).

### Provision

Config: `infra/api-waf-config.json`

```powershell
pwsh scripts/provision-api-waf-rate-limits.ps1
```

ALB idle timeout (terraform or CLI):

```powershell
aws elbv2 modify-load-balancer-attributes `
  --load-balancer-arn arn:aws:elasticloadbalancing:us-east-1:100002491542:loadbalancer/app/rinx-staging-api-alb/1b2333ee58945139 `
  --attributes Key=idle_timeout.timeout_seconds,Value=120
```

Deploy origin middleware (no local Docker — use CodeBuild):

```powershell
pwsh scripts/codebuild-push-targeting-api.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1
```

Donor client: `js/targeting-engine.js` — `fetchWithRetry` honors `429` + `Retry-After`; no demo fallback on rate limit.

### Exit criteria

- [x] Rate limit rule live on zone `rinx.win` (cluster/run paths on www + api)
- [x] Donor ARM from www succeeds under normal use (`smoke-www-proxy.mjs` 9/9)
- [x] `targeting-engine.js` retries 429 with backoff; user toast on exhaustion
- [x] ALB idle timeout 120s (verified via `describe-load-balancer-attributes`)
- [x] Origin `rate_limit.py` + tests; deployed via `codebuild-push-targeting-api.ps1`
- [x] Runbook in this doc + `ARCHITECTURE-AND-OPS.md`

## PR-22d — Rotation runbook

1. `rinx/staff-api-key` — quarterly; update Pages `RINX_STAFF_API_KEY` + ECS task def
2. `grok-rinx-cloudflare-admin-api` — on personnel change only
3. `RINX_OPS_GATE_SECRET` — monthly while 22a active
4. Aurora nocodb creds — per `sync-staff-end-user-vault.ps1` audit

## PR-22e — IAM least privilege

- ECS task role: `rds-data:ExecuteStatement` on cluster ARN only
- S3: `rinx-segment-exports/*` read/write only
- Secrets Manager: explicit resource ARNs (no `*`)

## PR-22f — Audit

- `staff_ops.gate_auth_events` (optional table): timestamp, actor hint, success/fail — no password logs
- Extend `insert_commit_audit` metadata for COI promote/dismiss

## PR-22g — Data plane

- Confirm Aurora not publicly accessible
- Bastion/tunnel documented for break-glass only
- Postgres MCP scoped to `staff_ops` (existing guardrail)

## Roadmap position

```
PR-21b (COI) → PR-22a (temp gate) → PR-22b–h (hardening stack) → PR-21 (1Password)
                     ↓
              PR-16.5 crowd merge (parallel OK)
```

## Verification

```powershell
# Gate off when secrets unset; gate on after set-ops-gate-secrets.ps1
curl -s https://ops.rinx.win/api/auth/status
curl -s -o NUL -w "%{http_code}" https://ops.rinx.win/api/v1/staff/segments/meta  # expect 401
```