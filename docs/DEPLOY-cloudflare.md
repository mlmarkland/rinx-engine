# Cloudflare deployment — agent + manual

RINX uses **Cloudflare** for static surfaces:

| Host | Bundle | Build script | Deploy copies |
|------|--------|--------------|---------------|
| `www.rinx.win` | Donor site | `node scripts/build-deploy.mjs` | `C:\dev\rinx\deploy` + `C:\dev\rinx-deploy` |
| `ops.rinx.win` | Segment Studio | `node scripts/build-ops-studio.mjs` | `C:\dev\rinx\ops-deploy` + `C:\dev\rinx-deploy-ops` |

**Important:** Custom domain `ops.rinx.win` is bound to Cloudflare Pages branch **`production`** (project `rinx-ops-main`). `deploy-cloudflare.mjs --ops` deploys to that branch by default. `www.rinx.win` uses branch **`main`**.

Every build writes **two identical copies** (byte-verified). That gives you treble redundancy with the source repo: edit in `dev/rinx`, ship from either deploy folder.

`api.rinx.win` and `staff.rinx.win` stay on **AWS** (Terraform/ECS) — not Cloudflare Pages.

### Pre-deploy snapshot (recommended)

Before deploys that touch API + www + ops together (e.g. PR-16-class changes):

```powershell
pwsh scripts/snapshot-live-state.ps1 -Label my-deploy-tag
```

Captures live HTTP probes, ECS task definition, ECR image digest, Aurora `staff_ops` summary, and **full copies** of current `deploy/` + `ops-deploy/` bundles. See `ROLLBACK.md` inside the snapshot folder for hot rollback commands.

---

## Give the Grok agent Cloudflare access

The agent runs shell commands on your machine. It does **not** need your Cloudflare **password** — only an **API token** with the minimum Pages permissions.

### Recommended: AWS Secrets Manager

Same pattern as `rinx/staff-api-key`. Store the token in AWS; the deploy script fetches it automatically.

```powershell
pwsh scripts/provision-cloudflare-secret.ps1 `
  -ApiToken "your_cloudflare_api_token" `
  -AccountId "your_32_char_account_id" `
  -PagesProjectWww "rinx-win" `
  -PagesProjectOps "rinx-ops"
```

Secret id: `rinx/cloudflare-deploy` · JSON shape:

```json
{
  "apiToken": "...",
  "accountId": "...",
  "pagesProjectWww": "rinx-win",
  "pagesProjectOps": "rinx-ops"
}
```

**Why AWS over a plain env var:** one rotation point, matches your other RINX secrets, agent already has `aws` CLI access, nothing sensitive in a local file that might get copied or committed.

### Dev fallback: local file

Use `.env.cloudflare.local` only if you prefer not to hit AWS from your laptop (overrides AWS when env vars are set explicitly).

### Step 1 — Create an API token

1. Log in to [Cloudflare Dashboard](https://dash.cloudflare.com/)
2. **My Profile → API Tokens → Create Token**
3. Use template **Edit Cloudflare Pages** (or custom with):
   - **Account** → Cloudflare Pages → **Edit**
   - **Account** → Account Settings → **Read** (to resolve account ID)
4. Scope the token to your RINX account only.
5. Copy the token once — it is not shown again.

### Step 2 — Get Account ID

Dashboard → any zone → right sidebar **Account ID** (32-char hex).

### Step 3 — Store credentials (pick one)

**AWS (recommended):**

```powershell
pwsh scripts/provision-cloudflare-secret.ps1 -ApiToken "..." -AccountId "..."
```

**Local file (dev fallback):**

```powershell
copy .env.cloudflare.example .env.cloudflare.local
# edit CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, project names
```

Project names must match your **Cloudflare Pages** project slugs (Dashboard → Workers & Pages → project name).

### Step 4 — Pages secrets for ops (one-time)

Segment Studio proxy needs the staff API key **on Cloudflare**, not in the static bundle:

1. Pages → **rinx-ops** (or your ops project) → **Settings → Environment variables**
2. Production secret: `RINX_STAFF_API_KEY` = value from AWS `rinx/staff-api-key`
3. Optional: `API_BASE` = `https://api.rinx.win`

### Step 5 — Enable Cloudflare Access on ops (PR-22b)

One-time: onboard **Zero Trust** in the Cloudflare dashboard, then:

```powershell
pwsh scripts/provision-ops-cloudflare-access.ps1
```

Allowlist: `infra/ops-access-config.json` (`rinx.win` email domain + optional contractor emails). The worker reads `Cf-Access-Authenticated-User-Email` for audit attribution. PR-22a temp password gate retired.

### Step 6 — Tell the agent

Once `rinx/cloudflare-deploy` exists in AWS (or `.env.cloudflare.local`), say:

> “Deploy www and ops to Cloudflare”

The agent will:

```powershell
cd C:\dev\rinx
node scripts/build-deploy.mjs          # www — dual copy
node scripts/build-ops-studio.mjs      # ops — dual copy
node scripts/deploy-cloudflare.mjs --www --ops
```

---

## Manual deploy (either copy works)

**Dashboard upload:** Workers & Pages → project → **Upload assets** → select entire `deploy/` or `ops-deploy/` folder.

**Wrangler CLI:**

```powershell
cd C:\dev\rinx
npx wrangler pages deploy deploy --project-name rinx-win --branch production
npx wrangler pages deploy ops-deploy --project-name rinx-ops-main --branch production
```

Use `C:\dev\rinx-deploy` or `C:\dev\rinx-deploy-ops` interchangeably — they are identical to the primary folders.

---

## Agent workflow rule

Whenever the agent changes **www** static assets (`index.html`, `js/`, `css/`, `images/`, etc.):

1. Run `node scripts/build-deploy.mjs`
2. Confirm both `deploy/` and `../rinx-deploy/` match (`BUILD.json` identical)
3. Deploy with `node scripts/deploy-cloudflare.mjs --www` (if credentials present)

Whenever the agent changes **Segment Studio**:

1. Run `node scripts/build-ops-studio.mjs`
2. Confirm `ops-deploy/` and `../rinx-deploy-ops/` match
3. Deploy with `node scripts/deploy-cloudflare.mjs --ops`

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `Missing Cloudflare credentials` | Create `.env.cloudflare.local` per Step 3 |
| Wrong project name | Set `CF_PAGES_PROJECT_WWW` / `CF_PAGES_PROJECT_OPS` |
| Studio API 401/503 | Set Pages secret `RINX_STAFF_API_KEY` on ops project |
| Partial site break | Never upload single files — always full folder |
| `wrangler` not found | `npx wrangler@latest` (script uses this automatically) |

---

## Security notes

- `.env.cloudflare.local` is gitignored — never commit tokens.
- Prefer a **Pages-only** token, not Global API Key.
- Rotate the token if exposed; revoke in Cloudflare dashboard.
- Staff API key stays in Cloudflare Pages secrets / AWS Secrets Manager — not in the Studio JS bundle.