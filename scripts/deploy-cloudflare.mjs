/**
 * Deploy pre-built bundles to Cloudflare Pages via wrangler.
 *
 * Credential resolution (first match wins):
 *   1. CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID env vars
 *   2. .env.cloudflare.local (dev fallback)
 *   3. AWS Secrets Manager rinx/cloudflare-deploy (recommended)
 *
 * Usage:
 *   node scripts/deploy-cloudflare.mjs --www          # www.rinx.win from deploy/
 *   node scripts/deploy-cloudflare.mjs --ops          # ops.rinx.win from ops-deploy/
 *   node scripts/deploy-cloudflare.mjs --www --ops    # both
 *   node scripts/deploy-cloudflare.mjs --dry-run --www
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const ENV_FILE = path.join(ROOT, '.env.cloudflare.local')
const AWS_SECRET_ID = process.env.RINX_CLOUDFLARE_SECRET_ID || 'grok-rinx-cloudflare-admin-api'
const AWS_REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1'

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = val
  }
}

loadEnvFile(ENV_FILE)

function loadFromAwsSecret() {
  const result = spawnSync(
    'aws',
    [
      'secretsmanager',
      'get-secret-value',
      '--secret-id',
      AWS_SECRET_ID,
      '--region',
      AWS_REGION,
      '--query',
      'SecretString',
      '--output',
      'text',
    ],
    { encoding: 'utf8', shell: process.platform === 'win32' },
  )
  if (result.status !== 0) return null
  const raw = (result.stdout || '').trim()
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const deployWww = args.includes('--www') || (!args.includes('--ops') && args.length === 0)
const deployOps = args.includes('--ops')

function normalizeAwsSecret(raw) {
  if (!raw || typeof raw !== 'object') return null
  const token =
    raw.apiToken ||
    raw['grok-rinx-cloudflare-admin-api'] ||
    Object.values(raw).find((v) => typeof v === 'string' && v.startsWith('cf'))
  const accountId = (raw.accountId || raw.accountID || '').trim()
  const pagesProjectWww = (raw.pagesProjectWww || '').trim()
  const pagesProjectOps = (raw.pagesProjectOps || '').trim()
  if (!token || !accountId) return null
  return { apiToken: token, accountId, pagesProjectWww, pagesProjectOps }
}

let credentialSource = 'env'
const awsSecret = normalizeAwsSecret(loadFromAwsSecret())
if (awsSecret) {
  if (!process.env.CLOUDFLARE_API_TOKEN && awsSecret.apiToken) {
    process.env.CLOUDFLARE_API_TOKEN = awsSecret.apiToken
  }
  if (!process.env.CLOUDFLARE_ACCOUNT_ID && awsSecret.accountId) {
    process.env.CLOUDFLARE_ACCOUNT_ID = awsSecret.accountId
  }
  if (!process.env.CF_PAGES_PROJECT_WWW && awsSecret.pagesProjectWww) {
    process.env.CF_PAGES_PROJECT_WWW = awsSecret.pagesProjectWww
  }
  if (!process.env.CF_PAGES_PROJECT_OPS && awsSecret.pagesProjectOps) {
    process.env.CF_PAGES_PROJECT_OPS = awsSecret.pagesProjectOps
  }
  if (awsSecret.apiToken && awsSecret.accountId) credentialSource = `aws:${AWS_SECRET_ID}`
}

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
const apiToken = process.env.CLOUDFLARE_API_TOKEN
const projectWww = process.env.CF_PAGES_PROJECT_WWW || 'rinx-win'
const projectOps = process.env.CF_PAGES_PROJECT_OPS || 'rinx-ops'

const targets = []
if (deployWww) {
  targets.push({
    name: 'www.rinx.win',
    project: projectWww,
    branch: process.env.CF_PAGES_BRANCH_WWW || process.env.CF_PAGES_BRANCH || 'main',
    dir: path.join(ROOT, 'deploy'),
    alias: path.join(ROOT, '..', 'rinx-deploy'),
  })
}
if (deployOps) {
  targets.push({
    name: 'ops.rinx.win',
    project: projectOps,
    branch: process.env.CF_PAGES_BRANCH_OPS || 'production',
    dir: path.join(ROOT, 'ops-deploy'),
    alias: path.join(ROOT, '..', 'rinx-deploy-ops'),
  })
}

function assertBundle(dir, label) {
  if (!fs.existsSync(path.join(dir, 'index.html')) && !fs.existsSync(path.join(dir, 'BUILD.json'))) {
    throw new Error(
      `${label} bundle missing at ${dir} — run build script first (build-deploy.mjs or build-ops-studio.mjs)`,
    )
  }
}

function runWrangler(projectName, directory, branch = process.env.CF_PAGES_BRANCH || 'main') {
  const env = { ...process.env }
  if (!env.CLOUDFLARE_API_TOKEN && apiToken) env.CLOUDFLARE_API_TOKEN = apiToken
  if (!env.CLOUDFLARE_ACCOUNT_ID && accountId) env.CLOUDFLARE_ACCOUNT_ID = accountId

  const wranglerArgs = [
    'pages',
    'deploy',
    directory,
    '--project-name',
    projectName,
    '--branch',
    branch,
    '--commit-dirty=true',
  ]
  console.log(`\n→ wrangler ${wranglerArgs.join(' ')}`)
  if (dryRun) return { status: 0 }

  const result = spawnSync('npx', ['wrangler@latest', ...wranglerArgs], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: true,
    env,
  })
  return result
}

if (!dryRun && (!apiToken || !accountId)) {
  console.error(`
Missing Cloudflare credentials.

Recommended — AWS Secrets Manager (same pattern as rinx/staff-api-key):
  pwsh scripts/provision-cloudflare-secret.ps1 -ApiToken <token> -AccountId <account_id>

Or create ${ENV_FILE} (dev fallback):
  CLOUDFLARE_API_TOKEN=...
  CLOUDFLARE_ACCOUNT_ID=...

See docs/DEPLOY-cloudflare.md
`)
  process.exit(1)
}

if (!dryRun) {
  console.log(`Cloudflare credentials: ${credentialSource}`)
}

for (const t of targets) {
  assertBundle(t.dir, t.name)
  if (fs.existsSync(t.alias)) {
    console.log(`Bundle: ${t.dir} (alias ${t.alias} should match)`)
  } else {
    console.log(`Bundle: ${t.dir}`)
  }
  const result = runWrangler(t.project, t.dir, t.branch)
  if (!dryRun && result.status !== 0) {
    process.exit(result.status || 1)
  }
  console.log(`✓ ${t.name} → project ${t.project}`)
}

if (dryRun) {
  console.log('\nDry run complete — no upload performed.')
}