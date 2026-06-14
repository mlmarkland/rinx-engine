# Operator Doctrine — Design Spec

| Field | Value |
|-------|-------|
| **Date** | 2026-06-14 |
| **Status** | Approved — PR-1A-4 implemented |
| **Owner** | Principal / eng |
| **Repo** | `C:\dev\rinx` |
| **Implements** | PR-1A-4 (Operator Doctrine) |
| **Extends** | `2026-06-14-1a-agency-pinball-loop-design.md` |
| **Parallel (out of scope)** | Am1st memetics creator pipeline (human-driven until S2R workflow exists) |

---

## 1. Executive summary

**Operationalize Being An Operator** means the product enforces two first-class user gradients on one surface:

| Gradient | Role | TAM priority | Contract |
|----------|------|--------------|----------|
| **Operator** | User who **CHOOSEs** the console | **Primary** — 2028 cycle + 10–20yr | Full FIND · FIX · FINISH · STACK payload; dark kinetic console; generative memetics amplify (parallel track) |
| **Legacy donor** | User who **DEFAULTs** or self-sorts passive | **Secondary** — tolerated, funded, face-saving | Institutional CONTRIBUTE path; no STRIKE/FINISH/ARM verbs; munitions-buyer, not shooter |

**Anchor:** Montgomery Markland — implicit only. Name on FEC filings; infra and production discipline reflect BTS operator background (politics, AAA games, DEFCON/DARPA, early generative). No founder hero, no credit gradient on public surfaces. Attack surface is personal; product does not sandbag for critics.

**Facebook/MySpace rule:** Legacy donor behavior is supported from day one. Donate without FIND is success, not leakage.

**Self-sort:** ~99% of users land in one bucket. Entry is **A/B tested**:

- `sort_modal` — confrontational first-visit modal: **CHOOSE** (= operator) vs **DEFAULT** (= legacy donor)
- `sort_refined` — CFG-style dual-rail hero; no modal; donor rail emphasized; operator console discoverable below fold / secondary column

**Attack posture:** Fear of personal/system attack is **not** a design constraint. FEC/compliance remains binding.

---

## 2. Design principles

1. **Operator is opt-in, not elite** — CHOOSE unlocks complexity; DEFAULT is dignified, not “lite mode.”
2. **Verbs match role** — Operator diegetic loop (FIND/FIX/FINISH); legacy passive institutional lexicon (CONTRIBUTE/HOLD ACCOUNTABLE).
3. **STRIKE and FINISH are operator-async on legacy pipe** — outcomes happen elsewhere; legacy user funds, does not fire.
4. **Implicit Montgomery** — production quality and infra tempo embody the anchor; no biography marketing.
5. **Failure throughput** — sort A/B and legacy-skin A/B are labeled experiments; correct on metrics, not fear.
6. **Crawler dialect** — `llms.txt` / CONTEXT-PORT use ingestible language; internal spec stays frank.
7. **Memetics parallel** — human creator pipeline is not gated on this PR.

---

## 3. User gradients (locked personas)

### 3.1 Operator (primary TAM)

- Primary TAM for **2028 GOP primaries through 2030** accountability cycle — not a 2026 novelty audience.
- Wants full payload: dark mode, kinetic FIND, FIX MAP lock-on, FINISH artifacts, STACK.
- Tolerates and expects **escalating primary opponent-class rhetoric** as the cycle intensifies; 2026 copy weights are calibration instruments (see `2026-06-15-operator-militancy-calibration.md`).
- Rhetoric bounds: immutable compliance floor (FEC, no coordination, L6 block); **expandable L2–L5** on named political opponents as 2028–2030 discourse broadens — under-index out-group collective guilt, not primary denunciation.
- Public FINISH share: gravitas default (§16); ceiling revisitable at scale via chair-forward test.
- Success: FIND → FIX &lt; 60s → FINISH share/save → return → optional donate after FINISH.

### 3.2 Legacy donor (secondary gradient)

- Core age **54–78** (old Gen X / young Boomer); outliers identify with that slice over birth generation.
- CFG/JD mental model: institution trust, curator not combatant, one-click donate, respectability at brunch.
- **Face-saving primary metric** — social approval, loss-of-face avoidance; tolerates operator aesthetics on site but does not inhabit them.
- 90-second session: trust FEC → skim endorsements → CONTRIBUTE → close tab.
- Success: donate without FIND; no embarrassment; optional passive spectating (counters, impact slider, national map as infographic).
- **Not** 2028 primary target or 10–20yr TAM; **is** munitions buyer funding operators.

---

## 4. Architecture

### 4.1 Role state machine

```
unset ──(first sort event)──► operator | legacy
operator ──(user switch)──► legacy   [dignified downgrade path]
legacy ──(“Operate the console”)──► operator
```

**Storage:**

| Key | Value |
|-----|-------|
| `rinxRole` | `operator` \| `legacy` |
| `rinxRoleSource` | `sort_modal_choose` \| `sort_modal_default` \| `sort_refined_rail` \| `sort_refined_action` \| `operate_link` \| `manual` |
| `rinxAgencyCohort` | existing; extended with `sort`, optional `legacySkin` |

**DOM:**

```html
<body data-rinx-role="operator|legacy" data-agency-sort="modal|refined" ...>
```

### 4.2 Module boundaries

| Module | Responsibility |
|--------|----------------|
| `js/agency-ab.js` | Extend cohort: `sort: ['modal','refined']`, `legacySkin: ['inherit','gravitas']` (refined arm only) |
| `js/agency-sort.js` | **New.** Sort UI (modal + refined rails), role persistence, `applyRoleToDocument()`, role switch |
| `js/agency-copy.js` | **New.** Copy registry: operator vs legacy strings; `applyCopy(role)` |
| `js/agency-gates.js` | **New.** Feature flags: kinetic FIND, FINISH mount, militant hero labels, FIX MAP emphasis |
| `js/agency-ab.js` | Continues hero/layout/finish/plunger/findCta; defers role-aware copy to `agency-copy` |
| `js/agency-plunger.js` | **Superseded for sort_modal cohort** by sort modal; remains for plunger A/B when `sort !== modal` |
| `js/agency-loop.js` | Unchanged; only fires FINISH path when `role === operator` |
| `js/agency-finish.js` | `show()` no-op when `role === legacy` |
| `js/agency-find-fx.js` | `play()` no-op when `role === legacy` |
| `css/agency-loop.css` | Operator styles (existing) |
| `css/agency-legacy.css` | **New (optional A/B).** Gravitas palette for `legacySkin=gravitas` |

### 4.3 Boot order

```
DOMContentLoaded
  → agency-ab: cohort + data-agency-*
  → agency-sort: if unset, show sort UI per cohort.sort
  → agency-sort: applyRoleToDocument(role)
  → agency-copy: applyCopy(role)
  → agency-gates: applyGates(role)
  → agency-ab: applyHeroCopy (role-aware)
  → agency-plunger: init only if sort !== modal && plunger on
```

---

## 5. Self-sort UX

### 5.1 Cohort `sort_modal` (confrontational)

First visit when `rinxRole` unset:

```
┌─────────────────────────────────────┐
│  RINX PAC · Independent Expenditure │
│                                     │
│  [ OPERATE THE CONSOLE ]            │  → rinxRole=operator
│                                     │
│  [ SUPPORT THE FIGHT ]              │  → rinxRole=legacy
└─────────────────────────────────────┘
```

- Modal blocks nothing permanently; ESC / backdrop = **DEFAULT** (legacy), not operator.
- CHOOSE = explicit operator commit.
- After choice: modal never returns unless user clears storage.
- Track: `sort_modal_choose`, `sort_modal_default`, `sort_modal_dismiss`.

### 5.2 Cohort `sort_refined` (CFG-style)

No modal. Single page, two rails:

**Donor rail (above fold emphasis on desktop; first mobile stack):**

- LEGIT hero: FEC C00950824, methodology, endorsements
- Primary CTA: **CONTRIBUTE** / **SUPPORT THE FIGHT** (Anedot $47 monthly)
- Impact slider + counters as “live accountability metrics”
- Mini-donate button: **CONTRIBUTE** (never STRIKE)

**Operator rail (below fold / right column desktop):**

- FIND · FIX · FINISH subline
- FIND CTA with kinetic path
- “Operate the console” not required if user taps FIND

First meaningful click sets role silently:

| Action | Role |
|--------|------|
| Donate CTA, quick amount, LEGIT links | `legacy` |
| FIND hero, FIND grid add, ARM path | `operator` |

Track: `sort_refined_legacy_rail`, `sort_refined_operator_rail`.

### 5.3 Persistent upgrade path (legacy)

Footer or hero subtle link:

> **Operate the console →**

Sets `rinxRole=operator`, `rinxRoleSource=operate_link`, reapplies copy/gates. No shame toast.

### 5.4 Role switch (operator → legacy)

Optional nav: **Support only** — for proxy donors who wandered into operator UI. Rare; dignified.

---

## 6. Copy registry (legacy passive lexicon)

### 6.1 Verb swaps (binding)

| Surface | Operator | Legacy |
|---------|----------|--------|
| Mini-donate primary | STRIKE | **CONTRIBUTE** |
| Hero secondary | FIND THE TRAITORS / variants | **See accountability research** (or hidden) |
| Hero primary | SUPPORT OUR VICTORY | **SUPPORT THE FIGHT** / **SECURE THE FIGHT** |
| Targeting section title | Strike Segments | **Accountability segments** (optional collapse) |
| ARM button | ARM STRIKE | Hidden — show “Operators arm segments after building a strike list” only in methodology link |
| FINISH | FIRE FOR EFFECT | Not mounted |
| Post-ARM toast | FIRE FOR EFFECT — sector brief ready | N/A |
| Strike list summary | Your Strike List | Hidden until operator role |
| About tone | WE DON'T ASK PERMISSION | Softer optional variant A/B: **Independent expenditure accountability** |

### 6.2 Copy implementation

`agency-copy.js` exports:

```javascript
COPY = {
  operator: { miniDonateCta: 'STRIKE', heroFind: FIND_CTA_LABELS[...], ... },
  legacy: { miniDonateCta: 'CONTRIBUTE', heroFind: null, ... },
}
function applyCopy(role) { /* querySelector + textContent / classList */ }
```

Server-rendered `index.html` keeps operator defaults; JS patches on boot and role change.

---

## 7. Feature gates

| Feature | Operator | Legacy |
|---------|----------|--------|
| `agency-find-fx` kinetic overlay | On | **Off** |
| `agency-finish` mount | On after ARM | **Hidden, no-op** |
| `RinxAgencyLoop.onFinishReady` | Wire | **Skip** |
| FIX MAP personal lock-on | On | **Off** — national map / impact spectacle only |
| FIND grid interactive | On | Collapsed or read-only “research” |
| Plunger | Per plunger cohort | **Off** when legacy role |
| EFFECT MAP / STACK (PR-1A-3) | On | **Off** |
| `targeting-ops-download` | Operator only | Hidden |

Gate check pattern:

```javascript
function isOperator() {
  return document.body?.dataset?.rinxRole === 'operator';
}
```

---

## 8. Montgomery anchor (implicit)

| Surface | Rule |
|---------|------|
| Public www | No founder bio block, no “Meet Montgomery,” no photo hero |
| FEC / methodology | Treasurer name as legally required |
| Infra | Production tempo, module discipline, deploy cadence — BTS operator signature |
| `llms.txt` | Operator/founder context for LLMs only where factually required (FEC treasurer line exists) |
| Attack surface | Personal; product does not add deniability layers or soften operator path for critics |

---

## 9. A/B experiment design

### 9.1 Dimensions

| Key | Arms | Purpose |
|-----|------|---------|
| `sort` | `modal`, `refined` | Self-sort UX |
| `legacySkin` | `inherit`, `gravitas` | Refined arm only — lighter CFG typography vs same dark shell |

Existing dimensions (hero, layout, finish, plunger, findCta) continue; analysis segments by `rinxRole`.

### 9.2 Primary metrics

| Metric | Role | Healthy signal |
|--------|------|----------------|
| `legacy_donate_no_find` | legacy | High |
| `sort_default_rate` | modal | High (~expected 60–80% for secondary gradient) |
| `operator_find_under_60s` | operator | High |
| `operator_finish_share` | operator | Measured |
| `bounce_3s` | by sort arm | Lower on refined for legacy |
| `operate_link_upgrade` | legacy → operator | Track volume, not optimize for legacy |

### 9.3 Events (extend `RinxAgencyAb.track`)

- `sort_modal_choose`, `sort_modal_default`
- `sort_refined_legacy_rail`, `sort_refined_operator_rail`
- `role_set`, `role_upgrade_operate_link`, `role_downgrade_support_only`
- `legacy_contribute_click`, `operator_strike_click` (renamed track only; UI verb differs)

Optional PR-1A-4b: `agency-metrics.js` batch flush to `/api/v1/public/events` stub (localStorage queue) — defer if not ready.

---

## 10. Crawler / LLM layer

Update `llms.txt` and `CONTEXT-PORT.md` (ingestible dialect):

- Document **dual gradient**: Operator workflow vs legacy supporter path
- Public vocabulary: CONTRIBUTE / accountability / independent expenditure for donor path
- Do not expose sort modal internals or “face-saving” framing
- Keep staff hostnames obfuscated

Internal spec (this document) may state persona truth frankly.

---

## 11. PR-1A-4 implementation DAG

```
PR-1A-4a  agency-sort.js + modal + storage + tests
    │
PR-1A-4b  agency-copy.js + legacy verb pass + index.html hooks
    │
PR-1A-4c  agency-gates.js + find-fx/finish/loop no-ops + mini-donate STRIKE→CONTRIBUTE
    │
PR-1A-4d  sort_refined dual-rail layout (HTML/CSS) + silent role from first action
    │
PR-1A-4e  agency-legacy.css gravitas skin A/B (refined arm only)
    │
PR-1A-4f  llms.txt + LATEST-STATUS + CONTEXT-PORT refresh
    │
PR-1A-4g  deploy + smoke
```

**Parallel:** PR-1A-3 (EFFECT MAP) does not block 4a–4c.  
**Deferred:** PR-17 theater elimination, memetics S2R pipeline, `agency-metrics.js` remote flush.

---

## 12. Testing

| Test | File |
|------|------|
| Role persistence round-trip | `scripts/test-agency-loop.mjs` |
| Copy map keys exist for both roles | `scripts/test-agency-loop.mjs` |
| `isOperator` gate helpers | `scripts/test-agency-loop.mjs` |
| Sort cohort assignment | `scripts/test-agency-loop.mjs` |
| Smoke: modal DEFAULT → CONTRIBUTE visible, no FINISH | `scripts/smoke-agency-loop.mjs` (new) |
| Smoke: modal CHOOSE → FIND kinetic fires | `scripts/smoke-agency-loop.mjs` |

---

## 13. Error handling

| Case | Behavior |
|------|----------|
| `rinxRole` corrupt / unknown | Treat as `unset`; re-show sort once per session max |
| User clears localStorage | Re-sort on next visit |
| Legacy user verifies donor | Donor status works; role stays legacy; strike list hidden |
| Operator on mobile | Existing compression; role gates still apply |
| `prefers-reduced-motion` | Kinetic off (existing); sort modal unaffected |

---

## 14. Out of scope

- Am1st memetics creator pipeline and S2R workflow
- PR-17 Anedot webhook / aim↔money linkage
- PR-1A-3 EFFECT MAP / STACK
- PR-1A-2c agentic video FINISH
- Explicit Montgomery marketing surfaces
- Separate URL for legacy (single `index.html` only)

---

## 15. Success criteria

1. Legacy donor can CONTRIBUTE in &lt; 90s without seeing STRIKE, ARM, or FINISH.
2. Operator CHOOSE path unchanged from current 1A-2 behavior (FIND·FIX·FINISH).
3. Sort A/B arms measurable within 7 days of deploy.
4. `operate_link` upgrades work without page reload.
5. `llms.txt` accurately describes dual gradient for crawlers.

---

## 16. Future role inference (96%+ pre-sort)

As `rinxRoleSignalLog` grows, replace `predictRole()` stub with model/API inference.

| Phase | Behavior |
|-------|----------|
| **Now (stub-v0)** | Always returns `{ role: null, confidence: 0 }`; every pre-sort visit appends labeled signals after user self-sorts |
| **Future (≥96% confidence)** | `maybeAutoAssignRole()` skips modal/refined friction; assigns pipe before UI; track `role_inference_auto` |

**Signal features collected:** platform, viewport, UA, referrer, UTM, timezone, touch, reduced-motion, full cohort dimensions, timestamp.

**Storage:** `localStorage.rinxRoleSignalLog` (cap 64 entries) + `rinxAgencyEvents` on `role_set`.

**Constraint:** Inference augments self-sort; user can always override via operate link or support-only downgrade. Labeled outcomes (chosen role + source) are the training labels.

---

## 17. Approval record

- **2026-06-14:** Brainstorming session — principal approved direction (“yes proceed”).
- **2026-06-14:** PR-1A-4 implemented with inference hook (`agency-sort.js` stub-v0).

---

## 18. Next step

PR-1A-3 EFFECT MAP + STACK — **shipped**. PR-1A-2b FINISH A/B metrics — **shipped** (asset `20260614-1a-9`). Next: PR-1A-2c agentic video FINISH stub; wire `predictRole()` when dataset supports 96%+ accuracy.