# 1A Agency Pinball Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the FIND · FIX · FINISH · STACK agency loop on www.rinx.win with dual patron/shooter paths, A/B failure-throughput infra, FIX MAP / EFFECT MAP split, and FINISH portfolio (static → agentic video).

**Architecture:** New focused modules (`agency-ab.js`, `agency-plunger.js`, `agency-loop.js`, `agency-finish.js`) orchestrate beats without bloating `main.js`. Platform hooks (`data-platform=mobile|desktop`) drive Tinder-compressed mobile vs LEGIT desktop layouts. A/B cohorts extend existing `rinxDonateVariant` pattern. Map layers split: FIX MAP = personal strike CDs only; EFFECT MAP = crowd + simulator (Phase 3). Node unit tests mirror extractable helpers in `scripts/test-agency-loop.mjs`.

**Tech Stack:** Vanilla JS (www), `css/app.css`, existing `district-map.js` / `targeting-engine.js` / `main.js`, Node `.mjs` tests, Cloudflare Pages deploy via `build-deploy.mjs` + `deploy-cloudflare.mjs --www`.

**Spec:** `docs/superpowers/specs/2026-06-14-1a-agency-pinball-loop-design.md`

**Shipped (2026-06-15):** PR-1A-1 · PR-1A-2 · PR-1A-4 · PR-1A-3 · PR-1A-2b — asset `20260614-1a-9` · deploy `bb1254ea`

**Current:** Task 12 paywall audit · **Next:** Task 13 metrics + failure loop · **Shipped:** PR-1A-2c video FINISH stub

---

## File map

| File | Responsibility |
|------|----------------|
| `js/agency-ab.js` | Cohort assignment (hero, layout, finish, plunger), `data-agency-*` on `<body>`, analytics `window.rinxAgencyEvent` |
| `js/agency-plunger.js` | First-visit LAUNCH modal; skippable; patron-safe |
| `js/agency-loop.js` | Beat state machine (find/fix/finish/stack), FIND bell (counter + map flash), permission toasts |
| `js/agency-finish.js` | Sector Brief, Shooter Card, IE Receipt render; canvas share; Intel Packet expand |
| `css/agency-loop.css` | Plunger, FINISH card, LEGIT rail, mobile compression |
| `index.html` | Hero copy, nav labels (FIX MAP), plunger shell, LEGIT anchor, script tags |
| `js/main.js` | Wire FIND tap → `agencyLoop.onFindTap`, strike list hooks |
| `js/district-map.js` | `setFixMapMode` / `setEffectMapMode` layer filters |
| `js/targeting-engine.js` | FINISH trigger post-ARM; demote CSV CTAs |
| `js/rinx-features.js` | Migrate donate variant into `agency-ab` or delegate |
| `scripts/test-agency-loop.mjs` | Unit tests for ab, plunger gate, finish payload builders |
| `scripts/smoke-agency-loop.mjs` | Playwright smoke: plunger skip, FIND tap, hero variants |

---

## PR DAG

```
PR-1A-1 (Phase 1) ──► PR-1A-2 (Phase 2 static FINISH) ──► PR-1A-2b (FINISH A/B)
                              │
                              └──► PR-1A-2c (agentic video stub) [parallel after 2]
PR-1A-1 ──► PR-1A-3 (Phase 3 EFFECT MAP + STACK)
```

Deploy after each PR: `node scripts/build-deploy.mjs` → `node scripts/deploy-cloudflare.mjs --www` → bump asset `?v=` + `lazy-bundles.js` `RINX_TARGETING_ENGINE_V` if targeting touched.

---

# PR-1A-1 — Phase 1: Loop skeleton + A/B + platform divergence

### Task 1: Agency A/B module + tests

**Files:**
- Create: `js/agency-ab.js`
- Create: `scripts/test-agency-loop.mjs`
- Modify: `index.html` (script tag before `main.js`)

- [ ] **Step 1: Write failing tests for cohort assignment**

Create `scripts/test-agency-loop.mjs`:

```javascript
/**
 * Agency loop unit tests. Run: node scripts/test-agency-loop.mjs
 */
import assert from 'assert';

function assignCohort(seed, config) {
  const keys = Object.keys(config.cohorts);
  const idx = Math.abs(hashString(seed)) % keys.length;
  return keys[idx];
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function detectPlatform(ua, width) {
  const mobile = width < 768 || /iPhone|Android|Mobile/i.test(ua || '');
  return mobile ? 'mobile' : 'desktop';
}

// --- tests ---
assert.strictEqual(detectPlatform('Mozilla/5.0 (iPhone)', 400), 'mobile');
assert.strictEqual(detectPlatform('Mozilla/5.0 (Windows NT)', 1280), 'desktop');

const cohorts = assignCohort('test-seed-1', {
  cohorts: { hero_agency: 1, hero_legit: 1 },
});
assert.ok(['hero_agency', 'hero_legit'].includes(cohorts));

console.log('test-agency-loop.mjs: all passed');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node C:\dev\rinx\scripts\test-agency-loop.mjs`  
Expected: FAIL — module not found (tests are inline first; after extraction, import from agency-ab)

- [ ] **Step 3: Implement `js/agency-ab.js`**

```javascript
(function (global) {
  const STORAGE_KEY = 'rinxAgencyCohort';
  const DEFAULT = {
    hero: ['agency', 'legit'],
    layout: ['standard', 'find_first'],
    finish: ['sector_brief', 'shooter_card', 'ie_receipt'],
    plunger: ['on', 'off'],
  };

  function hashString(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  function pick(key, options, seed) {
    const arr = options && options.length ? options : DEFAULT[key];
    const idx = Math.abs(hashString(`${seed}:${key}`)) % arr.length;
    return arr[idx];
  }

  function detectPlatform() {
    const w = global.innerWidth || 1024;
    const ua = global.navigator?.userAgent || '';
    return w < 768 || /iPhone|Android|Mobile/i.test(ua) ? 'mobile' : 'desktop';
  }

  function getOrAssignCohort() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    const seed = `${Date.now()}-${Math.random()}`;
    const cohort = {
      seed,
      platform: detectPlatform(),
      hero: pick('hero', null, seed),
      layout: pick('layout', null, seed),
      finish: pick('finish', null, seed),
      plunger: pick('plunger', null, seed),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cohort));
    return cohort;
  }

  function applyCohortToBody(cohort) {
    const b = document.body;
    if (!b) return;
    b.dataset.agencyPlatform = cohort.platform;
    b.dataset.agencyHero = cohort.hero;
    b.dataset.agencyLayout = cohort.layout;
    b.dataset.agencyFinish = cohort.finish;
    b.dataset.agencyPlunger = cohort.plunger;
  }

  function track(event, detail) {
    global.rinxAgencyEvents = global.rinxAgencyEvents || [];
    global.rinxAgencyEvents.push({ event, detail, t: Date.now() });
    document.dispatchEvent(new CustomEvent('rinxAgency', { detail: { event, ...detail } }));
  }

  global.RinxAgencyAb = { getOrAssignCohort, applyCohortToBody, detectPlatform, track };
})(window);
```

- [ ] **Step 4: Add script to `index.html` before `main.js`**

```html
<script src="/js/agency-ab.js?v=20260614-1a-1" defer></script>
```

- [ ] **Step 5: Refactor tests to import logic (duplicate extract or read file); run tests**

Run: `node C:\dev\rinx\scripts\test-agency-loop.mjs`  
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add js/agency-ab.js scripts/test-agency-loop.mjs index.html
git commit -m "feat(1a): agency A/B cohort module + tests"
```

---

### Task 2: Plunger modal (LAUNCH)

**Files:**
- Create: `js/agency-plunger.js`
- Create: `css/agency-loop.css`
- Modify: `index.html`, `css/app.css` (import agency-loop)

- [ ] **Step 1: Add plunger HTML shell before `</main>` in `index.html`**

```html
<div id="agency-plunger" class="agency-plunger hidden" role="dialog" aria-modal="true" aria-labelledby="agency-plunger-title">
  <div class="agency-plunger__panel">
    <h2 id="agency-plunger-title" class="agency-plunger__title">FIND YOUR OPPONENT</h2>
    <p class="agency-plunger__sub">Permission to Aim.</p>
    <button type="button" id="agency-plunger-cta" class="btn-primary agency-plunger__cta">IDENTIFY TARGET</button>
    <button type="button" id="agency-plunger-skip" class="agency-plunger__skip">skip</button>
  </div>
</div>
```

- [ ] **Step 2: Add CSS in `css/agency-loop.css`**

```css
.agency-plunger { position: fixed; inset: 0; z-index: 200; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.85); }
.agency-plunger.hidden { display: none; }
.agency-plunger__panel { text-align: center; padding: 2rem; max-width: 22rem; }
.agency-plunger__title { font-size: 1.75rem; font-weight: 900; letter-spacing: 0.02em; }
.agency-plunger__sub { margin-top: 0.5rem; color: var(--text-secondary, #a8a29e); }
.agency-plunger__cta { margin-top: 1.5rem; width: 100%; }
.agency-plunger__skip { margin-top: 1rem; background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 0.875rem; }
```

- [ ] **Step 3: Implement `js/agency-plunger.js`**

```javascript
(function (global) {
  const SEEN_KEY = 'rinxPlungerSeen';

  function shouldShow(cohort) {
    if (localStorage.getItem(SEEN_KEY) === '1') return false;
    if (cohort?.plunger === 'off') return false;
    return true;
  }

  function markSeen() {
    localStorage.setItem(SEEN_KEY, '1');
  }

  function focusFindGrid() {
    const el = document.getElementById('most-wanted') || document.getElementById('most-wanted-enhanced');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function init(cohort) {
    const root = document.getElementById('agency-plunger');
    if (!root || !shouldShow(cohort)) return;

    root.classList.remove('hidden');
    document.getElementById('agency-plunger-cta')?.addEventListener('click', () => {
      markSeen();
      root.classList.add('hidden');
      global.RinxAgencyAb?.track('plunger_identify', {});
      focusFindGrid();
    });
    document.getElementById('agency-plunger-skip')?.addEventListener('click', () => {
      markSeen();
      root.classList.add('hidden');
      global.RinxAgencyAb?.track('plunger_skip', {});
    });
  }

  global.RinxAgencyPlunger = { init, shouldShow, markSeen };
})(window);
```

- [ ] **Step 4: Link CSS — add to `index.html` `<head>`**

```html
<link rel="stylesheet" href="/css/agency-loop.css?v=20260614-1a-1">
```

- [ ] **Step 5: Boot plunger on DOMContentLoaded in `agency-ab.js` tail or small boot snippet in `index.html`**

```javascript
document.addEventListener('DOMContentLoaded', () => {
  const c = window.RinxAgencyAb?.getOrAssignCohort();
  if (c) window.RinxAgencyAb.applyCohortToBody(c);
  window.RinxAgencyPlunger?.init(c);
});
```

- [ ] **Step 6: Manual verify — plunger shows once, skip works, donate link still clickable in nav**

- [ ] **Step 7: Commit**

```bash
git add js/agency-plunger.js css/agency-loop.css index.html
git commit -m "feat(1a): FIND YOUR OPPONENT plunger modal"
```

---

### Task 3: Hero + LEGIT anchor + copy system

**Files:**
- Modify: `index.html` (hero section ~lines 108–125)
- Modify: `js/agency-ab.js` (applyHeroCopy)

- [ ] **Step 1: Add hero variant markup**

Replace single hero CTA block with:

```html
<div id="hero-agency" class="hero-variant" data-hero-variant="agency">
  <p class="text-sm font-bold tracking-widest text-primary-brand mb-2">FIND · FIX · FINISH</p>
  <p class="text-lg text-secondary">Permission to Aim. Personal independent expenditure.</p>
  <a href="#most-wanted" class="inline-block mt-6 btn-primary px-9 py-4 rounded-xl text-lg font-bold">FIND YOUR OPPONENT</a>
</div>
<div id="hero-legit" class="hero-variant hidden" data-hero-variant="legit">
  <p class="text-lg text-secondary">FEC C00950824 · Live voter-data engine · Independent expenditure only</p>
  <a href="https://secure.anedot.com/rinx/donate-1" target="_blank" rel="noopener noreferrer"
     class="inline-block mt-6 btn-primary px-9 py-4 rounded-xl text-lg font-bold">SUPPORT THE FIGHT</a>
  <p class="mt-3 text-xs text-muted"><a href="/methodology.html" class="nav-link">Methodology</a> · <a href="/endorsements" class="nav-link">Endorsements</a></p>
</div>
```

Keep existing h1; demote old paragraph donate-primary link to secondary or remove duplicate primary donate from hero when `hero_agency` active.

- [ ] **Step 2: Add `applyHeroCopy(cohort)` to `agency-ab.js`**

```javascript
function applyHeroCopy(cohort) {
  const agency = document.getElementById('hero-agency');
  const legit = document.getElementById('hero-legit');
  if (!agency || !legit) return;
  const showLegit = cohort.hero === 'legit' && cohort.platform === 'desktop';
  agency.classList.toggle('hidden', showLegit);
  legit.classList.toggle('hidden', !showLegit);
}
```

Call from DOMContentLoaded boot after `applyCohortToBody`.

- [ ] **Step 3: Add persistent donate rail below nav (patron path)**

```html
<div id="donate-rail" class="donate-rail border-b border-default bg-surface/80 text-center py-2 text-sm">
  <a href="https://secure.anedot.com/rinx/donate-1" target="_blank" rel="noopener noreferrer" class="font-bold text-primary-brand">DONATE</a>
  <span class="text-muted mx-2">·</span>
  <span class="text-secondary">100% independent expenditure</span>
</div>
```

Style in `agency-loop.css`: sticky below nav optional.

- [ ] **Step 4: Rename nav label Battle Map → FIX MAP**

In `index.html` nav + mobile menu: `Battle Map` → `FIX MAP` (href stays `#battle-map` until alias added).

- [ ] **Step 5: Commit**

```bash
git add index.html js/agency-ab.js css/agency-loop.css
git commit -m "feat(1a): hero A/B agency vs legit + donate rail"
```

---

### Task 4: Agency loop — FIND bell

**Files:**
- Create: `js/agency-loop.js`
- Modify: `js/main.js` (`addToStrikeList` success path)
- Modify: `index.html` (script tag)

- [ ] **Step 1: Add test for beat transitions in `test-agency-loop.mjs`**

```javascript
function nextBeat(current, event) {
  const table = {
    idle: { find_tap: 'find' },
    find: { fix_arm: 'fix' },
    fix: { finish_ready: 'finish' },
    finish: { stack_view: 'stack' },
  };
  return table[current]?.[event] || current;
}
assert.strictEqual(nextBeat('idle', 'find_tap'), 'find');
assert.strictEqual(nextBeat('find', 'fix_arm'), 'fix');
```

- [ ] **Step 2: Implement `js/agency-loop.js`**

```javascript
(function (global) {
  let beat = 'idle';

  function nextBeat(event) {
    const table = {
      idle: { find_tap: 'find' },
      find: { fix_arm: 'fix' },
      fix: { finish_ready: 'finish' },
      finish: { stack_view: 'stack' },
    };
    beat = table[beat]?.[event] || beat;
    return beat;
  }

  function onFindTap(candidateName) {
    nextBeat('find_tap');
    global.RinxAgencyAb?.track('find_tap', { candidateName });
    global.showToast?.('TARGET ACQUIRED', { duration: 2200 });
    pulseFixMap();
    global.updateBattleSeatRiskDisplay?.(1);
    if (!global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      document.getElementById('battle-map')?.classList.add('agency-bell-flash');
      setTimeout(() => document.getElementById('battle-map')?.classList.remove('agency-bell-flash'), 480);
    }
  }

  function pulseFixMap() {
    global.syncBattleMap?.();
  }

  function onFixArm() {
    nextBeat('fix_arm');
    global.RinxAgencyAb?.track('fix_arm', {});
  }

  function onFinishReady(job) {
    nextBeat('finish_ready');
    global.RinxAgencyAb?.track('finish_ready', { jobId: job?.jobId });
    global.RinxAgencyFinish?.show?.(job);
  }

  global.RinxAgencyLoop = { onFindTap, onFixArm, onFinishReady, getBeat: () => beat };
})(window);
```

- [ ] **Step 3: Wire `main.js` `addToStrikeList` after successful add**

```javascript
if (typeof window.RinxAgencyLoop?.onFindTap === 'function') {
  window.RinxAgencyLoop.onFindTap(candidateName);
}
```

- [ ] **Step 4: Add `.agency-bell-flash` CSS (outline pulse on `#battle-map`)**

- [ ] **Step 5: Run tests + smoke**

Run: `node C:\dev\rinx\scripts\test-agency-loop.mjs`  
Run: `node C:\dev\rinx\scripts\smoke-www-proxy.mjs`

- [ ] **Step 6: Commit**

```bash
git add js/agency-loop.js js/main.js scripts/test-agency-loop.mjs css/agency-loop.css index.html
git commit -m "feat(1a): FIND bell — TARGET ACQUIRED + FIX map flash"
```

---

### Task 5: FIX MAP personal layer only (Phase 1 scope)

**Files:**
- Modify: `js/district-map.js`
- Modify: `index.html` (map section heading)

- [ ] **Step 1: Add `fixMapPersonalOnly` flag — when true, hide segment overlay + forecast toggles default off**

In `district-map.js`, export or set `window.districtMap.setFixMapMode(true)` that:
- Shows strike-list yellow borders only
- Does not render committed segment hatch until EFFECT mode

- [ ] **Step 2: Update battle-map heading copy**

```html
<h2>...<span class="text-primary-brand">FIX MAP</span></h2>
<p class="text-secondary text-sm">Permission to Fire — your strike-list districts only.</p>
```

- [ ] **Step 3: Call `setFixMapMode(true)` on boot from `agency-loop.js` or map init**

- [ ] **Step 4: Run `node scripts/test-map-boot.mjs` against local or www**

- [ ] **Step 5: Commit**

```bash
git add js/district-map.js index.html
git commit -m "feat(1a): FIX MAP personal layer label + mode"
```

---

### Task 6: Mobile compression hooks

**Files:**
- Modify: `css/agency-loop.css`
- Modify: `index.html` (optional `find_first` layout)

- [ ] **Step 1: CSS — `[data-agency-platform=mobile]` collapses hero padding, floats FIND grid higher**

```css
[data-agency-platform="mobile"] #hero .hero-variant p { font-size: 0.95rem; }
[data-agency-layout="find_first"] #most-wanted { order: -1; } /* if using flex wrapper */
```

- [ ] **Step 2: When `layout===find_first'`, scroll to `#most-wanted` on load (mobile only)**

- [ ] **Step 3: Commit + deploy Phase 1**

```bash
node C:\dev\rinx\scripts\build-deploy.mjs
node C:\dev\rinx\scripts\deploy-cloudflare.mjs --www
```

Bump `lazy-bundles.js` / script query `?v=20260614-1a-1` if needed.

- [ ] **Step 4: Update `infra/LATEST-STATUS.json` lastStep note for PR-1A-1**

---

# PR-1A-2 — Phase 2: Static FINISH portfolio

### Task 7: Agency FINISH module — Sector Brief default

**Files:**
- Create: `js/agency-finish.js`
- Modify: `js/targeting-engine.js` (call `onFinishReady` after ARM segments render)
- Modify: `index.html` (FINISH container in targeting section)

- [ ] **Step 1: Add FINISH container HTML after segment table in `#targeting-engine`**

```html
<div id="agency-finish" class="agency-finish hidden" aria-live="polite"></div>
```

- [ ] **Step 2: Implement `buildFinishPayload(job, targets, cohort)` in `agency-finish.js`**

Returns `{ cdId, voterCount, segments, targets, variant }` from `currentJob` + `getExportTargets()`.

- [ ] **Step 3: Implement `renderSectorBrief(payload)` — HTML string with FIRE FOR EFFECT headline, rangefinder bars**

- [ ] **Step 4: `show(job)` picks variant from `document.body.dataset.agencyFinish`**

- [ ] **Step 5: Wire targeting-engine after successful ARM poll complete**

```javascript
window.RinxAgencyLoop?.onFixArm?.();
// after segments rendered:
window.RinxAgencyLoop?.onFinishReady?.(currentJob);
```

- [ ] **Step 6: Add tests for `buildFinishPayload` shape in `test-agency-loop.mjs`**

- [ ] **Step 7: Demote PRINT OPS BRIEF / DOWNLOAD — move under "Ops download" `<details>`**

- [ ] **Step 8: Commit + deploy**

```bash
git commit -m "feat(1a): Sector Brief FINISH + ARM wire-up"
```

---

### Task 8: Shooter Card + IE Receipt variants (A/B) — shipped PR-1A-2 + PR-1A-2b

**Files:**
- Modify: `js/agency-finish.js`
- Modify: `css/agency-loop.css`
- Modify: `js/agency-ab.js` (PR-1A-2b role-weighted pick + `trackFinish`)

- [x] **Step 1: `renderShooterCard(payload)` — dark palette, no literal card border/rank icons**

- [x] **Step 2: `renderIeReceipt(payload)` — FEC C00950824, amount placeholder, gravitas typography**

- [x] **Step 3: Primary CTAs per variant: SAVE / SHARE / CONFIRM**

- [x] **Step 4: `shareFinish()` — canvas 1200×675 for Shooter Card; text/Web Share fallback for other variants**

- [x] **Step 5: Track `finish_view`, `finish_share`, `finish_save`, `finish_print`, `operator_finish_share` via `RinxAgencyAb.trackFinish`**

- [x] **Step 6: Commit** — `feat(1a): PR-1A-2b FINISH A/B metrics + role-weighted variants`

---

### Task 9: Intel Packet expand + FIELD STRIP

**Files:**
- Modify: `js/agency-finish.js`

- [ ] **Step 1: Toggle `agency-finish__intel` panel with precinct table from segment geography**

- [ ] **Step 2: FIELD STRIP button expands intel; OPEN INTEL scrolls to panel**

- [ ] **Step 3: Print stylesheet `@media print` in `agency-loop.css` for intel panel only**

- [ ] **Step 4: Commit + deploy PR-1A-2**

---

# PR-1A-2c — Agentic video FINISH (stub)

### Task 10: Video FINISH pipeline stub

**Files:**
- Create: `js/agency-finish-video.js` (stub)
- Create: `docs/superpowers/specs/2026-06-14-agentic-finish-video-notes.md` (prompt template only)

- [ ] **Step 1: Define `enqueueFinishVideo(job, payload)` — stores session in `sessionStorage`, shows "Generating Fire For Effect recap…"**

- [ ] **Step 2: Document prompt template with API-sourced numbers only (no hallucinated counts)**

- [ ] **Step 3: Placeholder button "WATCH RECAP" disabled until pipeline wired**

- [ ] **Step 4: Commit — no external API until principal picks video provider**

---

# PR-1A-3 — Phase 3: EFFECT MAP + STACK

### Task 11: EFFECT MAP mode

**Files:**
- Modify: `js/district-map.js`
- Modify: `index.html` (toggle button on map section)

- [ ] **Step 1: `setEffectMapMode(true)` enables crowd overlay + simulator heat layer**

- [ ] **Step 2: UI toggle FIX MAP | EFFECT MAP — default FIX**

- [ ] **Step 3: STACK copy banner: `CONVERGING FIRE` + count from `map-state` API (or honest `BE FIRST ON THIS SECTOR` if zero)**

- [ ] **Step 4: Wire simulator slider to heat only when EFFECT mode active (`rinx-features.js`)**

- [ ] **Step 5: Post-FINISH auto-prompt toggle to EFFECT MAP once**

- [ ] **Step 6: Commit + deploy**

---

### Task 12: Paywall audit (spec §7)

**Files:**
- Modify: `js/main.js`, `js/targeting-engine.js`

- [ ] **Step 1: Document current gates (`isDonor`, `isVerified`, verify toasts)**

- [ ] **Step 2: Align — FIND + strike list + FIX map + FINISH preview free; live ARM + full export verified**

- [ ] **Step 3: Remove hardcoded `isVerified = true` if still present; use Anedot return + preview tier**

- [ ] **Step 4: Commit**

---

### Task 13: Metrics + failure loop

**Files:**
- Create: `js/agency-metrics.js` (optional batch flush)
- Modify: `docs/CONTEXT-PORT.md` (one paragraph on 1A loop)

- [ ] **Step 1: Expose `window.rinxAgencyEvents` export for manual/debug review**

- [ ] **Step 2: Document correction cadence in spec §18 — link from plan**

- [ ] **Step 3: `pwsh scripts/publish-ops-docs.ps1` after CONTEXT-PORT touch**

---

## Verification checklist (each PR)

```powershell
node C:\dev\rinx\scripts\test-agency-loop.mjs
node C:\dev\rinx\scripts\test-targeting-geo-logic.mjs
node C:\dev\rinx\scripts\smoke-www-proxy.mjs
node C:\dev\rinx\scripts\build-deploy.mjs
node C:\dev\rinx\scripts\deploy-cloudflare.mjs --www
```

---

## Spec coverage self-review

| Spec section | Task(s) |
|--------------|---------|
| FIND · FIX · FINISH copy | 3, 4, 7 |
| Plunger | 2 |
| Patron donate rail | 3 |
| FIX MAP | 5 |
| EFFECT MAP | 11 |
| FINISH portfolio | 7, 8, 9 |
| Agentic video | 10 |
| A/B infra | 1, 3, 8 |
| Mobile/desktop | 6, 1 |
| Paywall §7 | 12 |
| Failure events §18 | 13 |
| STACK copy | 11 |
| PR-17 deadline | Out of scope this plan (separate PR-17 plan Summer 2026) |

**Gaps intentionally deferred:** PR-16.5 algorithm, full video gen provider, Playwright CI gate (smoke script optional).

---

## Parallel roadmap (not this plan)

- **PR-17** by 2026-09-30 — theater elimination (Anedot webhook)
- **PR-16.5 lite** — EFFECT MAP crowd signal if commits sparse