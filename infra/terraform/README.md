# RINX AWS Infrastructure (Terraform)

**System docs (start here):** [../ARCHITECTURE-AND-OPS.md](../ARCHITECTURE-AND-OPS.md) · [../LATEST-STATUS.json](../LATEST-STATUS.json)  
**S3 mirror:** `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/`

**Region:** `us-east-1`  
**Account:** dedicated RINX PAC account  
**DNS:** Cloudflare (`www.rinx.win` static; `api.rinx.win` → ALB)

## Layout

```
infra/terraform/
  modules/
    vpc/          # rinx-{env}-vpc
    aurora/       # Aurora Serverless v2 PostgreSQL
    ecs-service/  # Fargate services (targeting-api, nocodb)
    alb/          # Application load balancer + ACM
    s3/           # Raw NC voter files + terraform state
    secrets/      # Secrets Manager references
  environments/
    staging/      # Smaller ACU, single tasks
    prod/         # Production sizing
  global/         # ECR, shared IAM roles, state backend
```

## Prerequisites

- AWS CLI authenticated (`aws sts get-caller-identity`)
- Terraform >= 1.5

## Bootstrap (once)

```powershell
cd infra/terraform/global
terraform init
terraform apply   # Creates S3 state bucket + DynamoDB lock table
```

## Deploy staging (`api.rinx.win`)

Stack: **ALB + ACM + ECS Fargate** running `rinx-targeting-api` with `RINX_FEATURE_SOURCE=aurora` (RDS Data API — no VPC tunnel).

### Phase 1 — ACM certificate

```powershell
cd C:\dev\rinx
pwsh scripts/staging-terraform-apply.ps1 -Phase cert
```

Add the **ACM validation CNAME** records from output in **Cloudflare DNS** (`api.rinx.win` zone, **DNS only / grey cloud**). Wait until ACM shows **Issued** in AWS Console.

### Phase 2 — Full apply

```powershell
pwsh scripts/staging-terraform-apply.ps1 -Phase apply
```

### Phase 3 — Push container image

```powershell
pwsh scripts/push-targeting-api-ecr.ps1
aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region us-east-1
```

### Phase 4 — Cloudflare DNS (production traffic)

| Record | Type | Target | Proxy |
|--------|------|--------|-------|
| `api` | CNAME | ALB DNS from `terraform output alb_dns_name` | Proxied (orange) |

SSL/TLS mode: **Full (strict)**.

Smoke: `curl https://api.rinx.win/v1/health` → `{"ok":true,"featureSource":"aurora"}`

`www.rinx.win` stays on Cloudflare static; the site calls `https://api.rinx.win/v1/cluster/run` directly (CORS enabled).

## Cost gates

Notify before apply if projected monthly idle exceeds: **$50 / $100 / $250 / $500 / $1000**.

## Existing resources (reuse vs replace)

| Resource | Decision |
|----------|----------|
| `rinx-s3-nc-vote-data-bucket-1` | **Keep** — raw NC files |
| `rinx-voter-data-1` Aurora | **Keep** — drop bad tables (Phase B), wire via Terraform data source |
| `rinx-voter-vpc` | **Reuse** initially; migrate to `rinx-prod-vpc` module later |
| `openclaw-backups-*` | **Deleted** (unrelated legacy bucket + alarms) |

## Cloudflare DNS (after ALB exists)

| Record | Type | Target |
|--------|------|--------|
| `api` | CNAME | ALB DNS name (proxied) |
| `staff` | CNAME | nocoDB ALB or same ALB with path rule |

`www` stays on Cloudflare static deploy (current workflow).