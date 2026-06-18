# RINX Grok — Corporate AWS Phase 3 handoff

**Updated:** 2026-06-18  
**Status:** **WAIT** — do not start satellite migration until Malibu Phase 2 cutover is Principal-signed  
**Your session:** `C:\dev\rinx` only · **Never** edit `C:\dev\maliburoad` or `C:\dev\markland-makato-harness`

---

## Bootstrap (copy-paste)

```
Run /rinx-pac

Read corporate handoff (in order):
1. C:\dev\rinx\docs\handoff\CORPORATE-AWS-PHASE3-HANDOFF.md  (this file)
2. C:\dev\markland-makato-harness\docs\handoff\LATEST-CORPORATE-AWS.json
3. C:\dev\markland-makato-harness\docs\handoff\CORPORATE-AWS-MIGRATION-PLAN.md
4. C:\dev\markland-makato-harness\docs\handoff\CORPORATE-AWS-INVENTORY.md
5. C:\dev\rinx\docs\PRINCIPAL-AND-HITL.md

Say: "Continue RINX — AWS satellite migration per corporate handoff"

Gate: Malibu Phase 2 must be complete (maliburoad-* out of God account) before any RINX cutover.
```

**S3 mirrors (console recovery — no laptop):**

| Bucket | Prefix | Canonical file |
|--------|--------|----------------|
| Corporate | `s3://markland-corporate-ops-100002491542/ops/architecture/` | `LATEST-CORPORATE-AWS.json`, `LATEST-BOOTSTRAP.json` |
| RINX | `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/` | `CORPORATE-AWS-PHASE3-HANDOFF.md`, `LATEST-STATUS.json` |

---

## What corporate finished (2026-06-18)

| Milestone | Status |
|-----------|--------|
| Org `o-rsuobvqy9w` + 3 member accounts | **Done** |
| Harness Phase 0 live in `725652782233` | **Done** — API `https://u7ekvrgx9j.execute-api.us-east-1.amazonaws.com` |
| Remote TF state + deploy keys in SM | **Done** — see corporate `bootstrap_recoverability` |
| Malibu Phase 2 parallel stack | **Not started** — corporate/Malibu session |
| RINX satellite migration | **Blocked** on Malibu sign-off |

### Member accounts

| Account | ID | OU | Executor |
|---------|-----|-----|----------|
| makato-harness-nonprod | `725652782233` | Makato | Corporate |
| malibu-road-prod | `371397508650` | Malibu Road | Corporate |
| rinx-pac-aws | `234617061633` | RINX PAC | **RINX Grok** |

---

## RINX Phase 3 scope (when unblocked)

**In scope** — move to `234617061633`:

- Aurora cluster + RDS secrets
- RINX S3 buckets (NC voter data, segment exports, ops docs mirror)
- ECS `rinx-staging-*` (targeting API)
- ALB, ECR, ACM `api.rinx.win`
- IAM roles `rinx-*`, Secrets Manager `rinx/*`

**Out of scope** — stay on Cloudflare / unchanged:

- `www.rinx.win`, `ops.rinx.win` (Pages + Access)
- FEC, Anedot, legal/banking
- Malibu `maliburoad-*`, Makato `makato-harness-*`

**Blue stack** — God account `100002491542` keeps RINX satellite runnable until green verified + Principal HITL cutover. See `CORPORATE-AWS-MIGRATION-PLAN.md` rollback section.

---

## Deploy lane (corporate provides)

RINX session uses **corporate** deploy credentials to assume into member accounts:

```powershell
aws login                                    # God account root
cd C:\dev\markland-makato-harness
pwsh scripts/fetch-deploy-credentials.ps1
$env:AWS_PROFILE = "markland-deploy"
```

`markland-deploy` can assume `OrganizationAccountAccessRole` on **all three** member accounts including `234617061633`. Terraform state key for RINX (when started): `rinx-pac/terraform.tfstate` in `markland-terraform-state-100002491542`.

---

## Principal / HITL

| Action | Who approves |
|--------|--------------|
| DNS/env cutover to green stack | Principal (default: Montgomery Markland) |
| Blue decommission after 30d | Principal HITL |
| RINX partial CoG active | CoG holder with `aws_root` / `infra_ops` gate — **RINX only** |
| Corporate full CoG | CoG holders — all verticals |

Bidirectional: `docs/PRINCIPAL-AND-HITL.md` ↔ corporate `CORPORATE-AWS-MIGRATION-PLAN.md`.

---

## RINX session — do now vs do later

### Do now (while waiting for Malibu)

1. Read handoff files above; confirm inventory still matches live God account.
2. Keep product work (`LATEST-STATUS.json` currentStep) — Phase 3 does not block PR-17 / Task 13.
3. After any edit to this file: `pwsh scripts/publish-ops-docs.ps1`
4. Do **not** cut over Aurora, ECS, or S3.

### Do later (after Principal Malibu sign-off)

1. Parallel stack in `234617061633` per `CORPORATE-AWS-MIGRATION-PLAN.md` Phase 3.
2. Migrate Terraform state: `C:\dev\rinx\infra\terraform\environments\staging` → remote key `rinx-pac/terraform.tfstate`.
3. Smoke green: `api.rinx.win` health, ARM, staff routes, Anedot webhook.
4. Principal HITL → DNS/ALB cutover → 30d blue retention.
5. Update `infra/ARCHITECTURE-AND-OPS.md` §5.4 (remote state = live).

---

## Corporate contact paths

| Need | Location |
|------|----------|
| Machine pointer | `markland-makato-harness/docs/handoff/LATEST-CORPORATE-AWS.json` |
| Full migration steps | `markland-makato-harness/docs/handoff/CORPORATE-AWS-MIGRATION-PLAN.md` |
| Inventory | `markland-makato-harness/docs/handoff/CORPORATE-AWS-INVENTORY.md` |
| Non-tech recovery | `markland-makato-harness/docs/runbooks/ROOT-RECOVERY-NONTECH.md` |

---

*Published via `publish-ops-docs.ps1` · Corporate authority: `markland-makato-harness`*