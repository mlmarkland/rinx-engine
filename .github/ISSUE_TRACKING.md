# GitHub Issues + Projects — RINX PAC

FEC: RINX PAC · C00950824 · Independent expenditure only.

## What is GitHub Projects?

**Projects** is GitHub’s built-in planning board (version 2 — often called “Projects” or “Project tables”). It is **not** the same as a repository or a milestone.

| Concept | What it is |
|---------|------------|
| **Issue** | A single bug, task, or idea — with labels, comments, links to PRs |
| **Pull request** | Code change; can “Fixes #12” to auto-close an issue |
| **Project** | A **cross-repo dashboard** that collects issues and PRs into views (Board, Table, Roadmap) |

Think of it as: **Issues = tickets**, **Projects = your kanban / sprint wall**.

### Projects vs milestones vs LATEST-STATUS

| Tool | Role for RINX |
|------|----------------|
| `infra/LATEST-STATUS.json` | **Authoritative eng queue** (machine + agent bootstrap) |
| **GitHub Issues** | Human triage, discussion, links to PRs/Sentry, mobile repros |
| **GitHub Projects** | Visual prioritization — what’s in flight this week |
| **Milestones** | Optional date buckets (e.g. “June 2026 field season”) |

**Rule:** When an issue maps to a roadmap step, add a `queue:*` label and mention the step ID from `LATEST-STATUS.json` in the body. Update `LATEST-STATUS.json` when work **starts/ships** — don’t duplicate the full queue in GitHub alone.

### Project views (recommended)

Create one project: **“RINX PAC — eng queue”**

| View | Type | Setup |
|------|------|--------|
| **Triage** | Board | Columns: Triage → Ready → In progress → Verify → Done |
| **Mobile** | Table | Filter: `label:area:mobile` |
| **P0** | Table | Filter: `label:priority:P0` |
| **Patron / ARM** | Table | Filter: `label:area:patron` OR `label:area:arm` |

**Custom fields** (add in Project settings):

- **Priority** — P0 / P1 / P2 (mirror labels)
- **Queue** — Task 13 / PR-12.5 / PR-17 / PR-16.5
- **Surface** — www / api / ops / infra

### Automations (GitHub UI)

In Project → Workflows:

- When **label added** `priority:P0` → set Status **Ready**
- When **issue closed** → set Status **Done**
- When **PR linked** → set Status **In progress**

---

## Labels

Defined in [`.github/labels.json`](labels.json). Sync with:

```powershell
pwsh scripts/setup-github-issues.ps1 -Repo mlmarkland/rinx-engine
```

### Label scheme

| Prefix | Examples | Use |
|--------|----------|-----|
| `type:` | bug, regression, task, ops | What kind of work |
| `priority:` | P0, P1, P2 | Urgency |
| `surface:` | www, api, ops, infra | Where it breaks |
| `area:` | mobile, patron, arm, map, agency | Product area |
| `queue:` | task-13, pr-12.5, pr-17 | Maps to roadmap |
| `source:` | sentry, e2e, manual | How we found it |
| `status:` | triage, ready, blocked | Triage state |

---

## Issue templates

| Template | When to use |
|----------|-------------|
| Bug report | Production or test failure |
| Mobile regression | iPhone SE / Safari / ARM / patron |
| Engineering task | Task 13, PR-12.5, PR-17, … |
| Ops incident | Deploy, ECS, Aurora, CF |

Templates live in [`.github/ISSUE_TEMPLATE/`](ISSUE_TEMPLATE/).

---

## Agent / CI workflow

### Filing from E2E failure

```bash
node scripts/test-www-flows.mjs || node scripts/file-e2e-issue.mjs
```

### Linking PRs

```
Fixes #12
```

### Sentry

1. Enable GitHub integration in Sentry.
2. On resolve: reference `Fixes #N`.
3. Add label `source:sentry` when creating from Sentry.

---

## One-time setup

```powershell
# 1. Authenticate
gh auth login

# 2. Sync labels + Project (repo: mlmarkland/rinx-engine)
pwsh scripts/setup-github-issues.ps1 -Repo mlmarkland/rinx-engine -CreateProject -SeedIssues

# 3. Push changes
git push -u origin main
```

Repository: **https://github.com/mlmarkland/rinx-engine** (private). Supersedes archived `rinx-archive`.

---

## Open backlog (seed with -SeedIssues)

- PR-12.5 ops patron grants
- Task 13 metrics + failure loop
- ARM rate-limit tuning / E2E stagger
- Real Safari Anedot return checklist