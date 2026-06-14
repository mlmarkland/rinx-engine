/**
 * Build ops.rinx.win deploy bundle (PR-20b Segment Studio).
 * Always writes TWO identical copies:
 *   1. dev/rinx/ops-deploy/
 *   2. dev/rinx-deploy-ops/   (redundant alias for upload/preview)
 *
 * Pages secrets: RINX_STAFF_API_KEY, optional API_BASE=https://api.rinx.win
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const STUDIO = path.join(ROOT, 'services', 'staff-studio')
const DEST = path.join(ROOT, 'ops-deploy')
const DEST_ALIAS = path.join(ROOT, '..', 'rinx-deploy-ops')

function rmrf(dir) {
  if (!fs.existsSync(dir)) return
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
}

function copyRecursive(src, dst) {
  const stat = fs.statSync(src)
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true })
    for (const name of fs.readdirSync(src)) {
      copyRecursive(path.join(src, name), path.join(dst, name))
    }
    return
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.copyFileSync(src, dst)
}

function countFiles(dir) {
  let n = 0
  let bytes = 0
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) {
      const sub = countFiles(p)
      n += sub.n
      bytes += sub.bytes
    } else {
      n += 1
      bytes += fs.statSync(p).size
    }
  }
  return { n, bytes }
}

console.log('Building Segment Studio (Vite)…')
const build = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
  cwd: STUDIO,
  stdio: 'inherit',
  shell: true,
})
if (build.status !== 0) {
  process.exit(build.status || 1)
}

const dist = path.join(STUDIO, 'dist')
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('Missing dist/index.html — build failed')
  process.exit(1)
}

rmrf(DEST)
fs.mkdirSync(DEST, { recursive: true })

for (const name of fs.readdirSync(dist)) {
  copyRecursive(path.join(dist, name), path.join(DEST, name))
}

copyRecursive(path.join(STUDIO, 'functions'), path.join(DEST, 'functions'))

const workerSrc = path.join(STUDIO, '_worker.js')
if (fs.existsSync(workerSrc)) {
  fs.copyFileSync(workerSrc, path.join(DEST, '_worker.js'))
}

const headersSrc = path.join(STUDIO, 'public', '_headers')
if (fs.existsSync(headersSrc)) {
  copyRecursive(headersSrc, path.join(DEST, '_headers'))
}

const builtAt = new Date().toISOString()
fs.writeFileSync(
  path.join(DEST, 'BUILD.json'),
  JSON.stringify(
    {
      builtAt,
      source: 'dev/rinx/services/staff-studio',
      script: 'scripts/build-ops-studio.mjs',
      host: 'ops.rinx.win',
    },
    null,
    2,
  ),
)

const readme = `# ops.rinx.win — Segment Studio (PR-20b)

Upload **everything in this folder** to Cloudflare Pages (ops.rinx.win).

Primary:  C:\\dev\\rinx\\ops-deploy
Alias:    C:\\dev\\rinx-deploy-ops  (same contents)

## Cloudflare Pages secrets (Production)
- RINX_STAFF_API_KEY — from AWS Secrets Manager rinx/staff-api-key
- API_BASE — https://api.rinx.win (optional)
## Access
Cloudflare Access on ops.rinx.win (PR-22b). Policy: infra/ops-access-config.json

Built: ${builtAt}
`
fs.writeFileSync(path.join(DEST, 'README-DEPLOY.txt'), readme)

fs.writeFileSync(
  path.join(DEST, 'UPLOAD-THIS-FOLDER.txt'),
  `FULL OPS DEPLOY BUNDLE — upload every file in this folder to Cloudflare Pages (ops.rinx.win).

Primary: C:\\dev\\rinx\\ops-deploy
Alias:   C:\\dev\\rinx-deploy-ops

Rebuild: cd C:\\dev\\rinx && node scripts/build-ops-studio.mjs
Deploy:  node scripts/deploy-cloudflare.mjs --ops

Built: ${builtAt}
`,
)

function mirrorToAlias() {
  if (fs.existsSync(DEST_ALIAS)) {
    console.log('Mirroring to', DEST_ALIAS)
    rmrf(DEST_ALIAS)
  }
  copyRecursive(DEST, DEST_ALIAS)
}

function assertMirrorsMatch() {
  const primary = countFiles(DEST)
  const alias = countFiles(DEST_ALIAS)
  if (primary.n !== alias.n || primary.bytes !== alias.bytes) {
    throw new Error(
      `Ops mirror mismatch: ops-deploy=${primary.n} files (${primary.bytes} B) vs rinx-deploy-ops=${alias.n} files (${alias.bytes} B)`,
    )
  }
  const buildPrimary = path.join(DEST, 'BUILD.json')
  const buildAlias = path.join(DEST_ALIAS, 'BUILD.json')
  if (!fs.existsSync(buildAlias)) {
    throw new Error(`Missing BUILD.json in alias copy: ${DEST_ALIAS}`)
  }
  if (fs.readFileSync(buildPrimary).compare(fs.readFileSync(buildAlias)) !== 0) {
    throw new Error('BUILD.json differs between ops-deploy/ and rinx-deploy-ops/')
  }
}

mirrorToAlias()
assertMirrorsMatch()

const stats = countFiles(DEST)
console.log(`\nOps deploy bundle: ${DEST}`)
console.log(`Alias copy:        ${DEST_ALIAS}`)
console.log(`Files: ${stats.n} · verified identical in both folders`)
console.log('Deploy: node scripts/deploy-cloudflare.mjs --ops')