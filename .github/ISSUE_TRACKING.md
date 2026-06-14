# GitHub Issues + Projects — RINX PAC

FEC: RINX PAC · C00950824 · Independent expenditure only.

**Repo:** https://github.com/mlmarkland/rinx-engine (private)  
**Project:** https://github.com/users/mlmarkland/projects/2 — *RINX PAC — eng queue*

---

## Two-layer status model (best practice)

Use **two different concepts** — do not overload one field:

| Layer | Field | Values | Meaning |
|-------|-------|--------|---------|
| **Roadmap lifecycle** | `lifecycle:*` label (+ Project **Lifecycle** column) | `done` · `partial` · `designed` · `stub` · `pending` · `deferred` · `in-progress` | Where this PR/task sits on the **roadmap** |
| **Sprint workflow** | Project **Status** column | Todo · In Progress · Done | What we're doing **this week** |
| **Triage** | `status:*` label | `triage` · `ready` · `blocked` | Bug/issue intake only |

### Lifecycle definitions

| Label | Use when |
|-------|----------|
| `lifecycle:done` | Shipped and verified (issue **closed**) |
| `lifecycle:partial` | Infra or code exists; exit criteria not met |
| `lifecycle:designed` | Spec/plan written; implementation not started |
| `lifecycle:stub` | Placeholder only (e.g. PR-1A-2c video) |
| `lifecycle:pending` | Queued — ready to schedule |
| `lifecycle:deferred` | Explicitly paused (PR-14.2, PR-21, …) |
| `lifecycle:in-progress` | Active eng work |

**Rule:** `infra/LATEST-STATUS.json` remains the **agent bootstrap queue** (current/next step). GitHub holds the **full roadmap** + human discussion. Re-sync after queue changes:

```bash
node scripts/sync-roadmap-github.mjs
```

Manifest: [`.github/roadmap-items.json`](roadmap-items.json)

---

## What is wired today

| Feature | Status |
|---------|--------|
| **Repo ↔ Project link** | `mlmarkland/rinx-engine` linked to Project #2 |
| **Roadmap issues** | ~39 issues (epics + PRs + backlog) + infra tracking #48–#56 |
| **Anedot exploration** | PR [#57](https://github.com/mlmarkland/rinx-engine/pull/57) · `docs/ANEDOT-ZAPIER-EXPLORATION.md` · session `infra/SESSION-LATEST.json` |
| **Milestones** | 1A shipped · Task 12 · Q2 2026 · Summer 2026 · Deferred |
| **Labels** | 38 — type, priority, surface, area, queue, lifecycle, roadmap |
| **Issue templates** | Bug · Mobile regression · Engineering task · Ops incident |
| **E2E auto-file** | `scripts/file-e2e-issue.mjs` |
| **Lifecycle column sync** | `node scripts/setup-project-github.mjs --sync-lifecycle` (labels → Project column) |
| **Built-in project workflows** | Sub-issues, item closed, PR linked/merged — enabled |
| **Actions CI** | Deferred — #50; deploy via Cloudflare/AWS scripts |

---

## Recommended Project views

**CLI limitation:** `gh project` has no view-create command; GraphQL exposes no `createProjectV2View` mutation. Views must be created in the Project UI (tracked in #48).

Create these in Project → **+ New view**:

| View | Type | Filter / group |
|------|------|----------------|
| **Active queue** | Board | Group: Status · Filter: `is:open` + `-label:lifecycle:done` |
| **Roadmap table** | Table | Show: Title, Lifecycle, Milestone, Labels · Sort: milestone |
| **Done** | Table | Filter: `label:lifecycle:done` or `is:closed` |
| **Deferred** | Table | Filter: `label:lifecycle:deferred` |
| **Mobile** | Table | Filter: `label:area:mobile` |
| **P0 / P1** | Table | Filter: `label:priority:P0` OR `label:priority:P1` |

### Project automations (Settings → Workflows)

Built-in workflows are on; **custom label → Status rules** are UI-only (tracked in #49).

- Issue **closed** → Status **Done**
- Label `lifecycle:in-progress` added → Status **In Progress**
- Label `priority:P0` added → Status **Todo** (or pin to top)
- PR **linked** to issue → Status **In Progress**
- New `mlmarkland/rinx-engine` issues → auto-add to project (filter: `repo:mlmarkland/rinx-engine is:issue`)

---

## Label scheme

| Prefix | Examples | Use |
|--------|----------|-----|
| `type:` | bug, regression, task, epic, ops | Kind of work |
| `lifecycle:` | done, partial, pending, deferred, … | **Roadmap state** |
| `priority:` | P0, P1, P2 | Urgency |
| `surface:` | www, api, ops, infra | Where |
| `area:` | mobile, patron, arm, map, agency | Product area |
| `queue:` | task-13, pr-12.5, pr-17 | Maps to LATEST-STATUS step |
| `roadmap:` | 1a, infra, staff | Track grouping |
| `source:` | sentry, e2e, manual | How we found it |
| `status:` | triage, ready, blocked | Bug triage only |
| `owner:` | human | Principal owns decision / merge |
| `agent:` | grok, blocked | Agent queue / blocked on human |

Sync labels: `pwsh scripts/setup-github-issues.ps1 -Repo mlmarkland/rinx-engine`

---

## Workflows

### New bug / regression

1. Use issue template (or E2E auto-file).
2. Add `status:triage` → triage → `status:ready` when actionable.
3. Add to Project; set Status **Todo**.

### Agent vs human ownership

- **Assignee:** always `mlmarkland` (accountability).
- **Agent work:** add `agent:grok`; Grok claims via comment + PR.
- **Blocked on you:** add `agent:blocked`, remove when unblocked.
- **Your decisions:** add `owner:human` on FEC, Anedot owner, deploy approval items.
- Optional GitHub App `rinx-agent[bot]` for automated comments — see [#56](https://github.com/mlmarkland/rinx-engine/issues/56).

### Starting roadmap work

1. Find issue (e.g. #2 Task 13).
2. Set `lifecycle:in-progress`, Project Status **In Progress**.
3. Update `infra/LATEST-STATUS.json` `currentStep`.
4. Branch: `git checkout -b task-13-metrics`.

### Shipping

1. PR body: `Fixes #2`
2. Close issue → `lifecycle:done` (sync script or manual).
3. Update `LATEST-STATUS.json` `completedSteps`.
4. Run `node scripts/sync-roadmap-github.mjs` to keep board current.

### E2E failure → issue

```bash
node scripts/test-www-flows.mjs 2>&1 | node scripts/file-e2e-issue.mjs
```

---

## Other GitHub features worth using (not yet enabled)

| Feature | When to add | RINX use |
|---------|-------------|----------|
| **GitHub Actions** | When you want CI on PRs | Run `test-www-flows.mjs`, `test-mobile-e2e.mjs` on push |
| **Branch protection** | Before collaborators | Require PR + passing checks on `main` |
| **Dependabot** | Now (low cost) | Alert on npm/pip CVEs in `staff-studio`, `targeting-api` |
| **Code scanning** | Optional | CodeQL on JS/Python |
| **Sentry ↔ GitHub** | When Sentry project exists | Auto-link stack traces to issues |
| **Sub-issues** | For epics (#5, #13, #14) | Break epics into trackable children |
| **GitHub Releases** | Per www deploy | Tag `www-20260614-1a-17` with deploy notes |
| **Wiki** | Skip | Docs live in repo `docs/` |

---

## Infra backlog (GitHub platform)

| Issue | Task |
|-------|------|
| [#48](https://github.com/mlmarkland/rinx-engine/issues/48) | Project views (UI) |
| [#49](https://github.com/mlmarkland/rinx-engine/issues/49) | Label-driven workflow automations (UI) |
| [#50](https://github.com/mlmarkland/rinx-engine/issues/50) | Actions CI — E2E on PR (no deploy) |
| [#51](https://github.com/mlmarkland/rinx-engine/issues/51) | Branch protection on `main` |
| [#52](https://github.com/mlmarkland/rinx-engine/issues/52) | Sentry ↔ GitHub |
| [#53](https://github.com/mlmarkland/rinx-engine/issues/53) | Epic sub-issues |
| [#54](https://github.com/mlmarkland/rinx-engine/issues/54) | GitHub Releases for deploy tags |
| [#55](https://github.com/mlmarkland/rinx-engine/issues/55) | CodeQL (optional) |
| [#56](https://github.com/mlmarkland/rinx-engine/issues/56) | Agent identity — `agent:grok` labels + optional `rinx-agent` App |

**Skipped (agreed):** Wiki, Discussions, GitHub Actions deploy.

---

## Scripts

| Script | Purpose |
|--------|---------|
| `scripts/bootstrap-rinx-engine-github.ps1` | One-time repo + project bootstrap |
| `scripts/setup-github-issues.ps1` | Labels, templates, optional seed |
| `scripts/setup-project-github.mjs` | Project audit, lifecycle sync, file tracking issues |
| `scripts/sync-roadmap-github.mjs` | **Full roadmap → issues + project** |
| `scripts/file-e2e-issue.mjs` | Auto-file from Playwright FAIL lines |

---

## Auth for agents (avoid repeated login prompts)

See `docs/DEPLOY-rinx.win.md` for deploy; for GitHub:

```powershell
# One-time — stores token in Windows Credential Manager (persists across sessions)
gh auth login -h github.com -p https -w
gh auth setup-git   # git push/pull uses gh token — no separate password

# Optional: refresh project scope (already done once)
gh auth refresh -h github.com -s project,read:project
```

**SSH vs HTTPS:** SSH keys eliminate password prompts for **git transport** only. The **GitHub CLI (`gh`)** uses its own OAuth token (keyring), not SSH. Best combo:

1. `gh auth login` once → agent uses `gh` for issues/projects without re-approval
2. `gh auth setup-git` → `git push` uses cached token
3. **Optional** SSH key for git if you prefer `git@github.com:` remotes — still run `gh auth login` for API

You should **not** need to re-approve device login unless the token expires or scopes change. If prompts recur, run `gh auth status` and `gh auth setup-git`.

---

## Links

- Issues: https://github.com/mlmarkland/rinx-engine/issues
- Project: https://github.com/users/mlmarkland/projects/2
- Milestones: https://github.com/mlmarkland/rinx-engine/milestones
- Supersedes archived `rinx-archive` (no connection to this repo)