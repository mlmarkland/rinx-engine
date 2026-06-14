#!/usr/bin/env node
/**
 * Create a GitHub issue from failed Playwright output (stdin or file).
 * Requires: gh auth login
 *
 *   node scripts/test-www-flows.mjs 2>&1 | node scripts/file-e2e-issue.mjs
 *   node scripts/file-e2e-issue.mjs --log /path/to.log
 */
import { spawnSync } from 'child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'fs';

const DEFAULT_REPO = 'mlmarkland/rinx-engine';
const GH = process.platform === 'win32' && !process.env.PATH?.includes('GitHub CLI')
  ? 'C:\\Program Files\\GitHub CLI\\gh.exe'
  : 'gh';

const args = process.argv.slice(2);
let repo = process.env.GITHUB_REPOSITORY || DEFAULT_REPO;
let logPath = '';
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--repo') repo = args[++i] || '';
  if (args[i] === '--log') logPath = args[++i] || '';
}

let text = '';
if (logPath) text = readFileSync(logPath, 'utf8');
else text = readFileSync(0, 'utf8');

const fails = [...text.matchAll(/^FAIL\s+(\S+)\s+—\s+(.+)$/gm)].map((m) => ({
  name: m[1],
  detail: m[2],
}));

if (!fails.length) {
  console.error('No FAIL lines found — not creating issue');
  process.exit(1);
}

const mobile = fails.some((f) => /mobile|iphone|se-/i.test(f.name));
const labels = [
  'type:regression',
  'source:e2e',
  'status:triage',
  mobile ? 'area:mobile' : 'surface:www',
  'priority:P1',
].join(',');

const body = [
  '## E2E failure (auto-filed)',
  '',
  '```',
  fails.map((f) => `FAIL ${f.name} — ${f.detail}`).join('\n'),
  '```',
  '',
  '## Repro',
  '```bash',
  'node scripts/test-www-flows.mjs',
  mobile ? 'node scripts/test-mobile-e2e.mjs' : '',
  '```',
  '',
  '## Authoritative queue',
  '`infra/LATEST-STATUS.json`',
].filter(Boolean).join('\n');

const title = mobile
  ? `[Mobile E2E] ${fails[0].name}`
  : `[E2E] ${fails[0].name}`;

const tmp = `${process.env.TEMP || '/tmp'}/rinx-e2e-issue.md`;
writeFileSync(tmp, body);

const r = spawnSync(
  GH,
  ['issue', 'create', '--repo', repo, '--title', title, '--label', labels, '--body-file', tmp],
  { encoding: 'utf8', shell: process.platform === 'win32' }
);
try {
  unlinkSync(tmp);
} catch (_) {}

if (r.status !== 0) {
  console.error(r.stderr || r.stdout);
  process.exit(r.status || 1);
}
console.log(r.stdout.trim());