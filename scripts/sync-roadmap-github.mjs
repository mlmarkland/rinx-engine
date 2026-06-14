#!/usr/bin/env node
/**
 * Sync roadmap manifest → GitHub Issues + Project.
 * Requires: gh auth login (repo + project scopes)
 *
 *   node scripts/sync-roadmap-github.mjs [--dry-run]
 */
import { readFileSync, writeFileSync, unlinkSync } from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const MANIFEST = join(ROOT, '.github', 'roadmap-items.json');
const REPO = 'mlmarkland/rinx-engine';
const PROJECT = 2;
const OWNER = 'mlmarkland';
const DRY = process.argv.includes('--dry-run');

const GH = process.platform === 'win32'
  ? 'C:\\Program Files\\GitHub CLI\\gh.exe'
  : 'gh';

function gh(args, { allowFail = false } = {}) {
  const argv = Array.isArray(args) ? args : [args];
  const r = spawnSync(GH, argv, { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0 && !DRY && !allowFail) {
    throw new Error((r.stderr || r.stdout || `gh ${argv.join(' ')}`).trim());
  }
  return (r.stdout || '').trim();
}

function buildLabels(item) {
  const labels = [
    `type:${item.type || 'task'}`,
    `lifecycle:${item.lifecycle}`,
  ];
  if (item.priority) labels.push(`priority:${item.priority}`);
  (item.surfaces || []).forEach((s) => labels.push(`surface:${s}`));
  (item.areas || []).forEach((a) => labels.push(`area:${a}`));
  if (item.queue) labels.push(`queue:${item.queue}`);
  if (item.id.startsWith('epic-')) labels.push('type:epic');
  if (item.id.startsWith('pr-1a') || item.id === 'epic-1a' || item.id === 'task-13') {
    labels.push('roadmap:1a');
  }
  if (['pr-14', 'pr-14.1', 'pr-14.2', 'pr-21', 'epic-segment-engine'].some((p) => item.id.startsWith(p) || item.id === p)) {
    labels.push('roadmap:staff');
  }
  const infraIds = /^pr-(10|11|12|13|14|15|22)|^pr-cog$|^infra-/;
  if (infraIds.test(item.id)) labels.push('roadmap:infra');
  return [...new Set(labels)];
}

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const idToIssue = new Map();

console.log(`Sync roadmap → ${REPO} (project #${PROJECT})${DRY ? ' [DRY RUN]' : ''}`);

if (!DRY) {
  gh(['project', 'link', String(PROJECT), '--owner', OWNER, '--repo', REPO.split('/')[1]], { allowFail: true });
  console.log('Linked repo to project');
}

const milestoneMap = new Map();
for (const ms of manifest.milestones || []) {
  if (DRY) {
    milestoneMap.set(ms.title, ms.title);
    continue;
  }
  const all = JSON.parse(gh(['api', `repos/${REPO}/milestones?state=all&per_page=100`]) || '[]');
  let found = all.find((m) => m.title === ms.title);
  if (!found) {
    found = JSON.parse(gh([
      'api', `repos/${REPO}/milestones`, '-X', 'POST',
      '-f', `title=${ms.title}`,
      '-f', `description=${ms.description || ''}`,
      '-f', `state=${ms.state || 'open'}`,
    ]) || '{}');
    console.log(`  milestone: ${ms.title} (#${found.number})`);
  } else {
    if (ms.state === 'closed' && found.state !== 'closed') {
      gh(['api', `repos/${REPO}/milestones/${found.number}`, '-X', 'PATCH', '-f', 'state=closed'], { allowFail: true });
    }
    console.log(`  milestone exists: ${ms.title} (#${found.number})`);
  }
  milestoneMap.set(ms.title, found.number);
}

if (!DRY) {
  const labels = JSON.parse(readFileSync(join(ROOT, '.github', 'labels.json'), 'utf8'));
  for (const label of labels) {
    gh(['label', 'create', label.name, '--repo', REPO, '--color', label.color,
      '--description', label.description, '--force']);
  }
  console.log(`Labels synced (${labels.length})`);
}

for (const item of manifest.items) {
  const labels = buildLabels(item);
  const labelArg = labels.join(',');

  if (item.existingIssue) {
    idToIssue.set(item.id, item.existingIssue);
    if (!DRY) {
      gh(['issue', 'edit', String(item.existingIssue), '--repo', REPO, '--add-label', labelArg]);
      if (item.lifecycle === 'done') {
        gh(['issue', 'close', String(item.existingIssue), '--repo', REPO]);
      }
      console.log(`  updated #${item.existingIssue}: ${item.title}`);
    } else {
      console.log(`  [dry] update #${item.existingIssue}: ${item.title}`);
    }
    continue;
  }

  const body = [
    '## Roadmap ID',
    `\`${item.id}\``,
    '',
    item.body || '_Synced from `.github/roadmap-items.json` + `infra/LATEST-STATUS.json`._',
    '',
    '## Authoritative queue',
    '`infra/LATEST-STATUS.json`',
  ].join('\n');

  const tmp = join(process.env.TEMP || '/tmp', `rinx-roadmap-${item.id}.md`);
  writeFileSync(tmp, body);

  if (DRY) {
    console.log(`  [dry] create: ${item.title} [${item.lifecycle}]`);
    continue;
  }

  const search = gh([
    'issue', 'list', '--repo', REPO,
    '--search', `in:title "${item.title}"`,
    '--json', 'number,title', '--limit', '1',
  ]);
  let issueNum = 0;
  try {
    const parsed = JSON.parse(search || '[]');
    if (parsed[0]) issueNum = parsed[0].number;
  } catch (_) {}

  if (!issueNum) {
    const args = [
      'issue', 'create', '--repo', REPO,
      '--title', item.title,
      '--label', labelArg,
      '--body-file', tmp,
    ];
    if (item.milestone) args.push('--milestone', item.milestone);
    const out = gh(args);
    const m = out.match(/issues\/(\d+)/);
    issueNum = m ? Number(m[1]) : 0;
    console.log(`  created #${issueNum}: ${item.title}`);
  } else {
    gh(['issue', 'edit', String(issueNum), '--repo', REPO, '--add-label', labelArg]);
    console.log(`  exists #${issueNum}: ${item.title}`);
  }

  if (issueNum && item.lifecycle === 'done') {
    gh(['issue', 'close', String(issueNum), '--repo', REPO]);
  }

  idToIssue.set(item.id, issueNum);
  try { unlinkSync(tmp); } catch (_) {}
}

if (!DRY) {
  const allIssues = gh([
    'issue', 'list', '--repo', REPO, '--limit', '100', '--state', 'all',
    '--json', 'number',
  ]);
  const issues = JSON.parse(allIssues || '[]');
  for (const issue of issues) {
    const url = `https://github.com/${REPO}/issues/${issue.number}`;
    gh(['project', 'item-add', String(PROJECT), '--owner', OWNER, '--url', url], { allowFail: true });
  }
  console.log(`Project board updated (${issues.length} issues)`);
}

console.log('Done.');
console.log(`Project: https://github.com/users/${OWNER}/projects/${PROJECT}`);
console.log(`Repo: https://github.com/${REPO}/issues`);