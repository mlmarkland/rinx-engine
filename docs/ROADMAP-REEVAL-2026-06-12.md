# RINX PAC — Mid-Roadmap Reevaluation & Reprioritization

| Field | Value |
|-------|-------|
| **Date** | 2026-06-12 |
| **Author** | Systems review (brainstorming + writing-plans session) |
| **FEC** | RINX PAC · C00950824 |
| **Repo** | `C:\dev\rinx` |
| **Status baseline** | `infra/LATEST-STATUS.json` v1.12.0 |
| **Prior roadmap** | `docs/ROADMAP-2026-06-11.md` |
| **Build velocity** | **~1 principal man-day** (strike launch → PR-20 complete, 2026-06-10 – 2026-06-12) |

**Purpose:** Honest mid-roadmap assessment of what shipped, what runs in production, where architecture is strong or fragile, and a reprioritized queue for the next 60–90 days.

> **Addendum (2026-06-15):** www product frame shifted to **1A Agency Console** (FIND·FIX·FINISH·STACK + dual operator/legacy gradient). Shipped through PR-1A-2b on `www.rinx.win`. Current eng queue per `infra/LATEST-STATUS.json` v1.24.0: PR-1A-2c video stub → paywall audit → PR-17. This reeval’s infra/studio grades remain valid; www UX priority now follows `docs/superpowers/plans/2026-06-14-1a-agency-pinball-loop.md`.

**Benchmarking note:** Grades and gap analysis in this document assume a **one-day build**, not a six-month roadmap. Deferred items (PR-16, nocoDB UX, server-side saved segments) are normal velocity tradeoffs, not schedule failure.

**Scoring rubric (1–10):**

| Dimension | Meaning |
|-----------|---------|
| **Value** | Donor/staff/product impact delivered or potential |
| **Health** | Production reliability, operability, debt level |
| **Fit** | Alignment with north star (WHO / WHERE / SCALE / AMMO) |
| **Priority** | Recommended eng urgency *now* (not historical importance) |

**Composite (shipped items):** `(Value × 0.4) + (Health × 0.35) + (Fit × 0.25)`  
**Composite (pending PRs):** `(Value × 0.35) + (Fit × 0.40) + (Priority × 0.25)` — Health N/A until shipped.

### Velocity-aware evaluation (stay out of the box)

Score on **two axes**, never one:

| Axis | Question |
|------|----------|
| **Architecture / feature set** | What exists, how healthy is it, what’s missing for field-ready? |
| **Build velocity** | How much principal time produced this? What’s a fair next step for *one more day*? |

**Why both matter:** Architecture-only scoring punishes fast builds for normal tradeoffs (HITL deferred, client-side state, paused nocoDB). Velocity-only scoring ignores real risks (public overlay without commit gate). Together they keep prioritization honest without paralysis.

**Anti-patterns to reject in session:**

| Trap | Box thinking | Velocity-aware response |
|------|--------------|-------------------------|
| “We’re behind roadmap” | Compare to PR-10–19 as if months elapsed | ~1 man-day to PR-20 — queue is *ahead* of calendar |
| “nocoDB is broken” | Re-provision grids until they work | Spec gap; API + Studio path is current; freeze until PR-14.2 |
| “Need ECS www + Node in prod” | Default enterprise topology | CF static + direct API works; PR-13 is optional |
| “Ship agents / event plane now” | Bleeding-edge FUTURE-ARCH doc as backlog | PR-16 first — trust loop before emergent loop |
| “Polish all 25 items” | Perfection before next PR | Ship PR-16; polishes are filler between milestones |

**Session rule:** Before expanding scope, ask: *“Is this the highest-leverage next man-day, or box-thinking debt repayment?”* If the latter, defer unless it blocks PR-16 or donor trust.

**Operating phrase (principal):** *“Don’t confuse motion with momentum.”*

| Motion (busy, low delta) | Momentum (compounds) |
|--------------------------|----------------------|
| nocoDB grid repairs without PR-14.2 spec | PR-16 HITL — unlocks trust + map + agents |
| Renaming staging labels before PR-16 ships | PR-21a geo — donor path matches Studio |
| 25 polish items while overlay is ungated | One ingest run when NCSBE files drop |
| Re-reading FUTURE-ARCHITECTURE for inspiration | Shipping the next man-day on the reprioritized queue |

Motion feels productive. Momentum changes what the system can do tomorrow.

---

## 1. Executive summary

RINX has crossed a meaningful milestone: **donor-facing Strike Segments on real NC Aurora data**, plus a **staff Segment Studio** on a separate ops plane — built in **roughly one principal man-day** (PR-1–9 through PR-20 hardening). The split architecture (Cloudflare static + ECS API + Aurora) is working and was validated live on 2026-06-12.

The project is **not** blocked on nocoDB. The critical path is **closing the trust loop**: PR-16 HITL commit gate so public map overlays require staff approval, then **donor ARM geo alignment** (PR-21a) so www and Studio speak the same geography language.

**Top 3 recommendations:**

1. **Ship PR-16** — highest leverage for compliance narrative and agent-swarm precursor.
2. **Ship PR-21a** — donor ARM currently CD-only; Studio already has county/precinct — align before field season.
3. **Freeze nocoDB UX** until Markland delivers PR-14.2 use cases — API/Studio backup paths are sufficient.

---

## 2. Live surface audit (2026-06-12)

| Surface | URL | HTTP | Role | Verdict |
|---------|-----|------|------|---------|
| Donor site | `https://www.rinx.win` | 200 | Strike list, ARM STRIKE, map, simulator | **Live** |
| Segment Studio | `https://ops.rinx.win` | 200 | Staff criteria GUI, preview/pull | **Live** (Access-gated) |
| Targeting API | `https://api.rinx.win` | 200 | ARM + segment engine | **Live** |
| nocoDB staff | `https://staff.rinx.win` | — | Workflow inbox (infra) | **Infra only** |

**API health snapshot:**

```json
{
  "ok": true,
  "featureSource": "aurora",
  "staffOpsSync": true,
  "segmentEngine": true,
  "segmentEngineVersion": 2,
  "featureSet": "pr-12-nc-history"
}
```

**ECS:** `rinx-staging-targeting-api` — ACTIVE, 1/1 tasks, rollout COMPLETED.

**Interpretation:** Production path is Aurora-backed, not demo JSON. Segment engine auth gate returns 401 without staff key (expected). Naming drift: Terraform/env says "staging" but `api.rinx.win` is production traffic — document and eventually rename to reduce operator error.

---

## 3. Architecture assessment

### 3.1 What we built (logical view)

```
Donor  → www.rinx.win (CF Pages main)
           └─► api.rinx.win/v1/cluster/run (ARM, Aurora)

Staff  → ops.rinx.win (CF Pages production + Access)
           └─► /api/* proxy → api.rinx.win/v1/staff/segments/*
           └─► S3 walk-list CSV + staff_ops.rinx_segment_exports

Ops    → staff.rinx.win (nocoDB ECS, paused UX)
           └─► staff_ops views (ingest, ARM review, export queue)

Data   → Aurora rinx-voter-data-1 (~9M reg / ~36M history)
         S3 rinx-s3-nc-vote-data-bucket-1 (raw NC + ops docs)
```

### 3.2 Strengths

| Area | Evidence | Score |
|------|----------|-------|
| Data plane | Aurora live at NC scale; PR-12 history features in cluster + segment engine | **9/10** Health |
| API isolation | FastAPI on ECS; donor path never exposes voter PII on www | **8/10** Health |
| Staff segment path | Filter DSL, async preview (CF 30s bypass), adjudication, export delete scope correct | **8/10** Value |
| Deploy redundancy | Dual-copy bundles (`deploy/` + `rinx-deploy/`, `ops-deploy/` + alias) | **8/10** Health |
| Documentation | LATEST-STATUS, ARCHITECTURE-AND-OPS, CONTEXT-PORT, S3 mirror refreshed | **8/10** Health |
| Pause discipline | nocoDB UX deferred with clear rationale — avoided sunk-cost grid churn | **9/10** Fit |

### 3.3 Weaknesses & risks

| Risk | Impact | Severity |
|------|--------|----------|
| **PR-16 not shipped** — overlay commit still `admin.html` + local `cluster-overlay.json` path in dev bridge; no `pending_review → committed` gate on public map | Trust / FEC narrative; accidental public exposure | **High** |
| **Saved segments client-only** — Studio definitions in browser storage, not `staff_ops` | Staff device loss = lost work; no shared segment library | **Medium** |
| **Terraform local state** — no remote backend applied | Drift risk, bus-factor on laptop state file | **Medium** |
| **"Staging" labels on prod** — ECS cluster/service naming | Operator mistakes during incidents | **Low–Med** |
| **nocoDB spec gap** — principal-only daily use; comms checklist never signed off | Field staff blocked on spreadsheet UX | **Med** (deferred by choice) |
| **Event plane / Anedot / PR-17+** — not started | No closed loop from donor behavior to staff dashboards | **Med** (future) |
| **www has no server-side donor events** — static site; limited observability | Harder to debug donor funnel | **Low–Med** |

---

## 4. Shipped work — scored inventory

### 4.1 Donor product (PR-1–9 + polish)

| Item | Value | Health | Fit | **Composite** | Rank |
|------|-------|--------|-----|---------------|------|
| Strike list + verification gate | 9 | 8 | 10 | **8.9** | 1 |
| ARM STRIKE (live Aurora) | 10 | 8 | 10 | **9.3** | **1** |
| Battle map + segment overlay | 9 | 7 | 9 | **8.3** | 3 |
| Ops export (CSV + print brief) | 8 | 8 | 8 | **8.0** | 4 |
| Impact simulator | 7 | 8 | 8 | **7.6** | 5 |
| Methodology transparency | 8 | 9 | 9 | **8.6** | 2 |
| Top 25 / Most Wanted | 8 | 8 | 9 | **8.3** | 3 |

**Notes:** ARM on Aurora is the flagship technical win. Map overlay works but lacks HITL gate (PR-16). Admin commit is powerful but should not remain the long-term only gate.

### 4.2 AWS / data infrastructure

| Item | Value | Health | Fit | **Composite** | Rank |
|------|-------|--------|-----|---------------|------|
| Aurora `rinx-voter-data-1` | 10 | 8 | 10 | **9.3** | **1** |
| S3 raw NC + ops doc mirror | 8 | 8 | 8 | **8.0** | 3 |
| ECS targeting-api + ALB + ACM | 9 | 8 | 9 | **8.6** | 2 |
| RDS Data API integration | 8 | 7 | 8 | **7.6** | 4 |
| `staff_ops` schema + migrations (004–009) | 8 | 8 | 9 | **8.3** | 3 |
| NC ingest (`nc-ingest`, PR-15) | 7 | 7 | 8 | **7.3** | 5 |
| nocoDB ECS (infra) | 5 | 6 | 5 | **5.3** | 6 |

**Notes:** Data plane is the moat. Ingest is manual-trigger (by design until NCSBE drops files). nocoDB infra scores low on *value delivered* because UX is paused — keep running, don't invest until PR-14.2.

### 4.3 Staff / segment engine (PR-20)

| Item | Value | Health | Fit | **Composite** | Rank |
|------|-------|--------|-----|---------------|------|
| PR-20a segment engine API | 9 | 8 | 10 | **8.9** | 1 |
| PR-20b Studio wizard (ops.rinx.win) | 9 | 8 | 10 | **8.9** | 1 |
| PR-20c engagement bands + adjudication | 8 | 8 | 9 | **8.3** | 2 |
| Studio hardening (async preview, reset, delete) | 8 | 9 | 8 | **8.3** | 2 |
| Cloudflare Access + Pages proxy | 7 | 9 | 8 | **8.0** | 3 |

**Notes:** PR-20 met its exit criterion (political pro pulls without SQL). Gaps: "Send for review" stubbed; server-side saved segment definitions missing.

---

## 5. Pending PRs — reprioritized queue

Previous order: PR-16 → PR-21a → PR-14.2 (deferred) → PR-17+.

### 5.1 Revised priority (next 60–90 days)

| Rank | PR | Title | Priority | Value | Fit | **Score** | Recommendation |
|------|-----|-------|----------|-------|-----|-----------|----------------|
| **1** | PR-16 | HITL commit gate | 10 | 9 | 10 | **9.6** | **Start immediately** |
| **2** | PR-21a | Donor ARM county/precinct | 9 | 8 | 9 | **8.7** | Queue right after PR-16 |
| **3** | PR-20d | Server-side saved segments | 7 | 7 | 8 | **7.5** | Small PR; high Studio UX payoff |
| **4** | PR-15 | Ingest runbook + alerts | 6 | 7 | 8 | **7.0** | When NCSBE files drop |
| **5** | PR-17 | Donor/site action ingest | 6 | 8 | 8 | **7.4** | After PR-16; minimal PII |
| **6** | PR-21 | 1Password staff vault | 5 | 6 | 7 | **6.1** | ~Aug 2026 when 2nd human |
| **7** | PR-18 | Email ops (SES) | 5 | 6 | 7 | **6.0** | After PR-16 trust path |
| **8** | PR-19 | Agent assist v0 | 4 | 7 | 8 | **6.3** | After PR-16; staff-only |
| **9** | PR-14.2 | nocoDB redesign impl | 3 | 5 | 6 | **4.8** | **Blocked** — Markland spec |
| **10** | PR-13 | ECS for www (optional) | 2 | 4 | 5 | **3.7** | Defer — CF Pages works |

### 5.2 PR-16 scope refinement (approved — Studio only)

**Goal:** No public map overlay until staff commits via **Segment Studio**.

| Component | Change |
|-----------|--------|
| Studio | **ARM Review** queue — approve → commit to public Battle Map |
| API | `GET /v1/staff/jobs`, `POST /v1/staff/jobs/{id}/commit` (requires prior review) |
| Public map | `/api/map-state` from Aurora `committed` jobs (CF function or api) |
| nocoDB | **Out of scope** — plane B only (SMS/social/knock routing per PR-14.2) |
| admin.html | Break-glass only after Studio path ships |

**Spec:** [PR-16-studio-hitl.md](./PR-16-studio-hitl.md)

**Exit test:** Donor ARM completes → job `pending_review` → staff commits → www map shows overlay within 60s.

### 5.3 PR-21a scope refinement

Align www ARM STRIKE geography with Studio:

- County / precinct pickers on donor path (optional advanced panel)
- Adaptive floor when selection too sparse
- Shared geo vocabulary from `/v1/staff/segments/meta`

### 5.4 Explicitly deprioritized (for now)

- PR-14.2b–14.2e nocoDB reprovision
- PR-13 www-on-ECS (Cloudflare static is fine)
- FUTURE-ARCHITECTURE pillars (Anedot national graph, EventBridge plane, agent swarm) — spec only until PR-16–17 land

---

## 6. Critical self-evaluation

### 6.1 What is working well

1. **North star discipline** — Systems map cleanly: Top 25 = WHO, Strike list = YOUR WHO, Map = WHERE, Simulator = SCALE, Segments = AMMO. Consumer vocabulary hides KMeans/sklearn.

2. **Courage to pause nocoDB** — Recognized spec gap vs tooling failure. Kept infra, stopped grid churn. API + Studio backup paths work.

3. **PR-20 delivery under fire** — Preview timeouts, CF 504, Dockerfile missing module — fixed in production hardening pass. Async preview pattern is reusable.

4. **Aurora-at-scale** — ~9M registration / ~36M history rows powering live ARM and segment engine. PR-12 history features (propensity, GOP loyalty) are real, not demo.

5. **Ops documentation culture** — LATEST-STATUS.json machine-readable state, S3 mirror, CONTEXT-PORT handoff. New sessions can bootstrap fast.

6. **Deploy hygiene** — Dual-copy builds, separate ops bundle, Cloudflare branch discipline (`main` vs `production`).

### 6.2 What needs improvement

1. **Trust gate incomplete (PR-16)** — Highest-risk gap. Public overlay without staff workflow undermines "aggregated segments only" and HITL story.

2. **Two-speed staff plane** — Studio is modern; nocoDB is frozen; admin.html is legacy. Three commit paths is confusing. Consolidate on API + Studio + one inbox.

3. **Client-side Studio state** — Saved segments and exports list depend on browser storage. Needs `rinx_segment_definitions` table (PR-20d).

4. **Observability** — No unified donor funnel events, no Sentry on API (plugin available), no structured alert on ingest failure.

5. **IaC maturity** — Local Terraform state, root-account CLI patterns, "staging" naming on production ECS.

6. **Roadmap doc drift** — `ROADMAP-2026-06-11.md` still lists PR-10–12 as future in places; Aurora adapter effectively done. This reeval doc supersedes priority sections until next refresh.

7. **25 polish items backlog** — Low risk but accumulates UX debt (Excel BOM, print margins, map legend contrast).

### 6.3 Honest project grade (mid-roadmap)

| Category | Grade | Notes |
|----------|-------|-------|
| Donor product (live) | **A-** | ARM on real data; missing geo depth + HITL |
| Staff segment tooling | **B+** | Studio strong; review/commit not wired |
| Data / AWS foundation | **A** | Aurora + ingest path credible |
| Staff workflow (nocoDB) | **C** | Infra yes, UX paused — intentional |
| Compliance / trust posture | **B-** | Good PII boundaries; HITL not enforced |
| Documentation & ops | **A-** | Strong; keep S3 mirror current |
| Future architecture (spec) | **B** | Ambitious; not yet incrementalized |

**Overall mid-roadmap:** **B+** — real political-machine skeleton with live ammo; needs trust loop and donor geo before calling it field-ready.

**Velocity-adjusted:** **A-** for ~1 man-day of principal time — Aurora-backed ARM, live API, Segment Studio, and ops doc discipline in 24 hours is exceptional leverage; remaining gaps are proportional, not structural.

---

## 7. Three approaches considered (brainstorming)

### Approach A — Trust-first (recommended)

PR-16 → PR-21a → PR-20d → PR-17. Freeze nocoDB. Maximize defensibility and donor/staff alignment.

**Pros:** Closes biggest narrative gap; smallest scope per PR.  
**Cons:** Delays nocoDB comms checklist and email ops.

### Approach B — Staff-plane-first

PR-14.2 redesign → reprovision nocoDB → PR-16.

**Pros:** Field/comms staff onboard faster.  
**Cons:** Spec still missing; history of grid fragility; blocks no donor work but distracts eng.

### Approach C — Growth-loop-first

PR-17 donor events → Anedot webhook stub → PR-19 agent summaries.

**Pros:** "Bleeding edge machine" optics.  
**Cons:** Builds on unsettled HITL; event plane without PR-16 is premature.

**Decision:** **Approach A.** Matches LATEST-STATUS.json and principal pause on nocoDB.

---

## 8. Revised dependency graph

```
[Aurora + ECS LIVE]
        │
        ├── PR-20 (DONE) ──► PR-16 (HITL) ──► PR-21a (ARM geo)
        │                         │
        │                         ├──► PR-20d (saved segments)
        │                         └──► PR-17 (donor events)
        │
        ├── PR-15 (ingest) ── on NCSBE file drop
        │
        └── PR-14.2 (DEFERRED) ── Markland use cases

PR-18 (email) ── after PR-16
PR-19 (agents) ── after PR-16
PR-21 (1Password) ── ~Aug 2026
FUTURE-ARCHITECTURE ── incremental after PR-17
```

---

## 9. Action items (next 2 weeks)

| # | Action | Owner | Exit |
|---|--------|-------|------|
| 1 | Implement PR-16 state machine + Studio Send for review | Eng | Job reaches `committed` only via staff |
| 2 | Gate public overlay on `committed` status | Eng | Map empty until commit |
| 3 | Spec PR-21a county/precinct UX on www (1-pager) | Eng + Principal | Approved mock or text spec |
| 4 | Add `rinx_segment_definitions` migration sketch | Eng | PR-20d ready to implement |
| 5 | Rename "staging" → "prod" in runbooks (docs only) | Ops | ARCHITECTURE-AND-OPS clarity |
| 6 | Markland: nocoDB use-case doc or explicit "principal-only indefinitely" | Principal | Unblocks or permanently closes PR-14.2 |
| 7 | Bump LATEST-STATUS after PR-16 ships | Eng | v1.12.0 |

---

## 10. Document locations

| Location | Path |
|----------|------|
| **Local (primary)** | `C:\dev\rinx\docs\ROADMAP-REEVAL-2026-06-12.md` |
| **S3 mirror** | `s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/ROADMAP-REEVAL-2026-06-12.md` |
| **Supersedes (priority sections only)** | `docs/ROADMAP-2026-06-11.md` § Current state / Suggested focus |

---

*Next refresh: after PR-16 ships or 2026-07-12, whichever comes first.*