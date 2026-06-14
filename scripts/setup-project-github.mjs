#!/usr/bin/env node
/**
 * GitHub Project #2 helpers — audit, lifecycle sync, tracking-issue bootstrap.
 * Views and custom workflow rules have no public create API (UI only).
 *
 *   node scripts/setup-project-github.mjs --audit
 *   node scripts/setup-project-github.mjs --sync-lifecycle [--dry-run]
 *   node scripts/setup-project-github.mjs --file-tracking-issues [--dry-run]
 */
import { readFileSync, writeFileSync, unlinkSync } from 'fs';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const REPO = 'mlmarkland/rinx-engine';
const PROJECT = 2;
const OWNER = 'mlmarkland';
const PROJECT_ID = 'PVT_kwHOBuvdvs4Bamm8';
const LIFECYCLE_FIELD_ID = 'PVTSSF_lAHOBuvdvs4Bamm8zhVdDlk';

const LIFECYCLE_OPTIONS = {
  done: '5fed1e53',
  partial: '5996bf3e',
  designed: '0ffbb172',
  stub: '7c3596c9',
  pending: '538636ac',
  deferred: 'f77f96de',
  'in-progress': '7d02f649',
};

const GH = process.platform === 'win32'
  ? 'C:\\Program Files\\GitHub CLI\\gh.exe'
  : 'gh';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const AUDIT = args.includes('--audit');
const SYNC_LIFECYCLE = args.includes('--sync-lifecycle');
const FILE_ISSUES = args.includes('--file-tracking-issues');

function gh(argv, { allowFail = false } = {}) {
  const r = spawnSync(GH, argv, { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0 && !allowFail) {
    throw new Error((r.stderr || r.stdout || `gh ${argv.join(' ')}`).trim());
  }
  return (r.stdout || '').trim();
}

function gql(query, variables = {}) {
  const argv = ['api', 'graphql', '-f', `query=${query}`];
  if (Object.keys(variables).length) {
    argv.push('-f', `variables=${JSON.stringify(variables)}`);
  }
  const out = gh(argv);
  const parsed = JSON.parse(out);
  if (parsed.errors?.length) {
    throw new Error(parsed.errors.map((e) => e.message).join('; '));
  }
  return parsed.data;
}

function lifecycleFromLabels(labels) {
  const lc = labels.find((l) => l.startsWith('lifecycle:'));
  return lc ? lc.replace('lifecycle:', '') : null;
}

function audit() {
  const data = gql(`query {
    user(login: "${OWNER}") {
      projectV2(number: ${PROJECT}) {
        title url
        views(first: 20) { nodes { name layout filter } }
        workflows(first: 20) { nodes { name enabled } }
      }
    }
  }`);
  const p = data.user.projectV2;
  console.log(`Project: ${p.title}`);
  console.log(p.url);
  console.log('\nViews (create via UI — no gh/GraphQL create mutation):');
  for (const v of p.views.nodes) {
    console.log(`  - ${v.name} (${v.layout})${v.filter ? ` filter=${v.filter}` : ''}`);
  }
  console.log('\nWorkflows (built-in; custom label rules = UI only):');
  for (const w of p.workflows.nodes) {
    console.log(`  - ${w.name}: ${w.enabled ? 'enabled' : 'disabled'}`);
  }
  console.log('\nRecommended views (ISSUE_TRACKING.md):');
  const recommended = [
    'Active queue — Board, group Status, filter is:open -label:lifecycle:done',
    'Roadmap table — Table, show Lifecycle/Milestone/Labels',
    'Done — filter label:lifecycle:done OR is:closed',
    'Deferred — filter label:lifecycle:deferred',
    'Mobile — filter label:area:mobile',
    'P0 / P1 — filter label:priority:P0 OR label:priority:P1',
  ];
  recommended.forEach((r) => console.log(`  - ${r}`));
}

function fetchProjectItems() {
  const items = [];
  let cursor = null;
  for (;;) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = gql(`query {
      user(login: "${OWNER}") {
        projectV2(number: ${PROJECT}) {
          items(first: 50${after}) {
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              content {
                ... on Issue {
                  number title
                  labels(first: 30) { nodes { name } }
                }
              }
              fieldValueByName(name: "Lifecycle") {
                ... on ProjectV2ItemFieldSingleSelectValue { name optionId }
              }
            }
          }
        }
      }
    }`);
    const page = data.user.projectV2.items;
    items.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) break;
    cursor = page.pageInfo.endCursor;
  }
  return items;
}

function syncLifecycle() {
  const items = fetchProjectItems();
  let updated = 0;
  for (const item of items) {
    const issue = item.content;
    if (!issue?.number) continue;
    const labels = (issue.labels?.nodes || []).map((n) => n.name);
    const target = lifecycleFromLabels(labels);
    if (!target || !LIFECYCLE_OPTIONS[target]) continue;
    const current = item.fieldValueByName?.name;
    if (current === target) continue;
    console.log(`  #${issue.number}: ${current || '(empty)'} → ${target}`);
    if (!DRY) {
      gql(`mutation {
        updateProjectV2ItemFieldValue(input: {
          projectId: "${PROJECT_ID}"
          itemId: "${item.id}"
          fieldId: "${LIFECYCLE_FIELD_ID}"
          value: { singleSelectOptionId: "${LIFECYCLE_OPTIONS[target]}" }
        }) { projectV2Item { id } }
      }`);
    }
    updated += 1;
  }
  console.log(`${DRY ? '[dry-run] ' : ''}Lifecycle sync: ${updated} item(s) updated`);
}

const TRACKING_ISSUES = [
  {
    title: '[Infra] GitHub Project #2 — create recommended views (UI)',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P1',
    body: `## Context
GitHub Projects has **no** \`gh project view-create\` command and **no** \`createProjectV2View\` GraphQL mutation. Views must be created in the Project UI.

Project: https://github.com/users/mlmarkland/projects/2

## Views to create (Project → + New view)

| View | Type | Filter / group |
|------|------|----------------|
| **Active queue** | Board | Group: Status · Filter: \`is:open\` + \`-label:lifecycle:done\` |
| **Roadmap table** | Table | Show: Title, Lifecycle, Milestone, Labels · Sort: milestone |
| **Done** | Table | Filter: \`label:lifecycle:done\` or \`is:closed\` |
| **Deferred** | Table | Filter: \`label:lifecycle:deferred\` |
| **Mobile** | Table | Filter: \`label:area:mobile\` |
| **P0 / P1** | Table | Filter: \`label:priority:P0\` OR \`label:priority:P1\` |

## Exit criteria
- [ ] All six views exist and filters match \`.github/ISSUE_TRACKING.md\`
- [ ] Rename default "View 1" to **Roadmap table** or archive it

## Reference
\`.github/ISSUE_TRACKING.md\` · \`node scripts/setup-project-github.mjs --audit\``,
  },
  {
    title: '[Infra] GitHub Project #2 — label-driven workflow automations (UI)',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P1',
    body: `## Context
Built-in workflows are enabled (auto-add sub-issues, item closed, PR linked, PR merged). **Custom label → Status rules** have no public create API — configure in Project → Settings → Workflows.

## Automations to add

| Trigger | Action |
|---------|--------|
| Issue **closed** | Status → **Done** (verify Item closed workflow) |
| Label \`lifecycle:in-progress\` added | Status → **In Progress** |
| Label \`priority:P0\` added | Status → **Todo** (or pin) |
| PR **linked** to issue | Status → **In Progress** |
| New issue in \`mlmarkland/rinx-engine\` | Auto-add to Project #2 (filter: \`repo:mlmarkland/rinx-engine is:issue\`) |

## Notes
- Free plan: **1** auto-add-from-repo workflow — use the filter above.
- Do **not** auto-add without filter (board noise).
- Lifecycle column is synced from labels via \`node scripts/setup-project-github.mjs --sync-lifecycle\` (run after roadmap sync).

## Exit criteria
- [ ] All five rules configured and tested on a scratch issue
- [ ] Documented in \`.github/ISSUE_TRACKING.md\`

## Skip (agreed)
Wiki, Discussions, GitHub Actions **deploy**`,
  },
  {
    title: '[Infra] GitHub Actions CI — E2E on PR (no deploy)',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P2',
    body: `## Scope
Run smoke/E2E on pull requests. **Deploy stays** on Cloudflare/AWS scripts (\`docs/DEPLOY-rinx.win.md\`).

## Suggested workflow
- Trigger: \`pull_request\` to \`main\`
- Jobs: \`node scripts/test-www-flows.mjs\`, optional \`test-mobile-e2e.mjs\`
- Secrets: staff keys only if needed; prefer mocked paths for PR CI

## Exit criteria
- [ ] \`.github/workflows/ci.yml\` exists
- [ ] PR shows required check (after branch protection)

## Skip
Deploy workflow — agreed.`,
  },
  {
    title: '[Infra] Branch protection on main',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P2',
    body: `## Scope
Before collaborators: require PR + passing checks on \`main\`.

## Suggested rules
- Require pull request before merging
- Require status checks (CI workflow when #40 exists)
- No force-push to \`main\`

## Exit criteria
- [ ] Branch protection rule enabled on \`main\`
- [ ] Documented in \`.github/ISSUE_TRACKING.md\``,
  },
  {
    title: '[Infra] Sentry ↔ GitHub issue linking',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P2',
    body: `## Scope
When Sentry project is live, enable GitHub integration to auto-file/link issues (\`source:sentry\` label).

## Exit criteria
- [ ] Sentry GitHub app installed on \`mlmarkland/rinx-engine\`
- [ ] Alert rules create issues with \`type:bug\` + \`source:sentry\``,
  },
  {
    title: '[Infra] Epic sub-issues — break down #5 and staff/infra parents',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P2',
    body: `## Scope
Use GitHub sub-issues under roadmap epics for trackable children.

## Parents (current)
- #5 — [Epic] 1A Agency Console
- #38 — [Epic] 25 minor polishes
- Consider new epics for Segment Engine (PR-20 track) and infra hardening (PR-22) if not already parent issues

## Exit criteria
- [ ] Each active epic has 3+ sub-issues with clear exit tests
- [ ] Sub-issues appear on Project #2 via auto-add sub-issues workflow`,
  },
  {
    title: '[Infra] GitHub Releases — www deploy tags',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P2',
    body: `## Scope
Tag each www deploy (e.g. \`www-20260614-1a-17\`) with release notes from deploy script / \`LATEST-STATUS.json\`.

## Exit criteria
- [ ] \`scripts/deploy-www.ps1\` (or equivalent) creates GitHub Release on success
- [ ] Release body links milestone + closed issues`,
  },
  {
    title: '[Infra] CodeQL code scanning (optional)',
    labels: 'type:task,lifecycle:pending,surface:infra,roadmap:infra,priority:P2',
    body: `## Scope
Optional CodeQL for JS/Python in \`staff-studio\`, \`targeting-api\`, www assets.

## Exit criteria
- [ ] \`.github/workflows/codeql.yml\` or GitHub default setup enabled
- [ ] No blocking false-positive flood on first run`,
  },
];

function issueExists(title) {
  const out = gh([
    'issue', 'list', '--repo', REPO,
    '--search', `in:title "${title}"`,
    '--json', 'number', '--limit', '1',
  ], { allowFail: true });
  try {
    const parsed = JSON.parse(out || '[]');
    return parsed[0]?.number || 0;
  } catch {
    return 0;
  }
}

function fileTrackingIssues() {
  const created = [];
  for (const item of TRACKING_ISSUES) {
    const existing = issueExists(item.title);
    if (existing) {
      console.log(`  exists #${existing}: ${item.title}`);
      created.push(existing);
      continue;
    }
    if (DRY) {
      console.log(`  [dry] create: ${item.title}`);
      continue;
    }
    const tmp = join(process.env.TEMP || '/tmp', `rinx-track-${Date.now()}.md`);
    writeFileSync(tmp, item.body);
    try {
      const out = gh([
        'issue', 'create', '--repo', REPO,
        '--title', item.title,
        '--label', item.labels,
        '--body-file', tmp,
      ]);
      const m = out.match(/issues\/(\d+)/);
      const num = m ? Number(m[1]) : 0;
      console.log(`  created #${num}: ${item.title}`);
      if (num) {
        gh(['project', 'item-add', String(PROJECT), '--owner', OWNER,
          '--url', `https://github.com/${REPO}/issues/${num}`], { allowFail: true });
        created.push(num);
      }
    } finally {
      try { unlinkSync(tmp); } catch (_) {}
    }
  }
  console.log(`Tracking issues: ${created.length} on project #${PROJECT}`);
  return created;
}

if (!AUDIT && !SYNC_LIFECYCLE && !FILE_ISSUES) {
  console.log(`Usage:
  node scripts/setup-project-github.mjs --audit
  node scripts/setup-project-github.mjs --sync-lifecycle [--dry-run]
  node scripts/setup-project-github.mjs --file-tracking-issues [--dry-run]`);
  process.exit(0);
}

if (AUDIT) audit();
if (SYNC_LIFECYCLE) syncLifecycle();
if (FILE_ISSUES) fileTrackingIssues();