# Python Voter Targeting Engine — Implementation Plan

**Status:** Draft · **Repo:** `dev/rinx` · **Principle:** Additive ammo layer, not a second game.

---

## North-star UX

> **Top 25 = WHO · Strike list = YOUR WHO · Battle cards = COST · Map = WHERE · Simulator = SCALE · Targeting = AMMO**

The targeting engine answers one question after the strike list is built:

**“I picked them — who do we reach on the ground to make the primary land?”**

It must feel like **firing a weapon** (short ritual, clear payoff), not a PhD dissertation (weights, k, feature vectors on the main path).

---

## UX Non-Collision Spec (binding for all PRs)

### System ownership — one job per control

| System | Owns | Must NOT do |
|--------|------|-------------|
| **Top 25** | Discovery, sort/filter, modal detail | Auto-change strike list from model output |
| **Strike list** | User’s committed targets | Inflate battle seat risk or simulator counts |
| **Battle cards** | Geographic seat-risk from RINO shields | Show voter counts or cluster scores |
| **Battle map** | PVI terrain + overlays | Become the primary results UI for targeting |
| **Impact simulator** | National scale fantasy (100k donors) | Recompute from clusters on every slider tick |
| **Targeting engine** | Segment “ammo” for strike-list districts | Override strike list, seat risk, or hero metrics |

### Counter rules — no sixth headline number

**Allowed public counters (unchanged):**

- `primary-targets-count` — strike list size
- `battle-seat-risk-count` — battle cards only
- Simulator: raised / challengers / defeated
- Map legend: risk / secured / strike / toss-up counts

**Targeting may add only inline summary text**, never a new hero counter:

```
5 targets → 11 segments → 48,200 voters in range
```

Place this **inside `#targeting-engine` results panel** and optionally as a **one-line footnote** under the simulator. Do not add a competing number beside seat risk.

### Input default — strike list is law

- Default run input = `localStorage.strikeList`
- Empty strike list → disabled run + CTA: **“Add targets from Most Wanted first”**
- Secondary action (collapsed): **“Run on full Top 25”** — never the default
- Model output **never writes** to `strikeList` without explicit user click (**“Add segment’s RINO to strike list”** per row only)

### Reset boundaries — do not merge

| Reset control | Clears |
|---------------|--------|
| Reset Battle Cards | `rinoActiveCards` only |
| Reset Strike List | `strikeList` only |
| Reset Simulator | slider only |
| Reset All My Choices | all three above |
| **Clear targeting run** (new) | `rinxLastTargetingRun`, cluster overlay toggle off — **does not** clear strike list or cards |

### Map z-order and color contract (PR-5)

Render order (bottom → top):

1. PVI base fill
2. Forecast overlay (toggle, `#map-forecast-btn`)
3. Competitive dim (`#map-competitive-btn`)
4. **Segment heat** (toggle, `#map-segments-btn`) — new
5. Seat at risk — orange `#ff883e` (battle cards)
6. Secured — green `#22c55e` (simulator)
7. Strike list — gold `#fbbf24` (always wins border weight on overlap)

**Segment heat style (subordinate, never recolor whole map):**

- Fill: same PVI base color at **0.55 opacity**
- Hatch overlay: diagonal `#a855f7` at 15% opacity (purple = outreach, distinct from gold/orange/green)
- Border: unchanged unless district is also strike target (gold border wins)

**Popup stacking (append only):**

```
[existing CD / PVI / incumbent / status lines]
—
Strike segments: 3 · Top: BORDER HAWKS (12,400 in range) · Hit: HOT
```

Do not replace strike-target or seat-risk status lines.

### Simulator coupling (PR-6) — nod, don’t fuse

- Simulator formulas stay primary
- If a completed targeting run exists, append footnote only:

  **“Last arm run: 11 segments — outreach efficiency modeled +8%”**

- Multiplier capped at **+15%** on challengers/defeated
- Clearing targeting run removes footnote; slider value unchanged

### Copy dictionary — weapon verbs only

| ❌ Never on main path | ✅ Always use |
|----------------------|---------------|
| Run KMeans simulation | **ARM STRIKE** / **LOAD TARGETING** |
| Simulate Python run | **ARM STRIKE** |
| Cluster manifest | **Strike segments** |
| KMeans / sklearn / feature vector | *(methodology only)* |
| Priority score 0.89 | **Hit rating: HOT** (≥0.85), **WARM** (0.70–0.84), **COLD** (&lt;0.70) |
| Precinct aggregate | **Voters in range** |
| Configure weights | **Tune focus** (collapsed) |
| Client-side simulation of production KMeans | **Load outreach segments for your strike list** |

### Academic content quarantine

- Feature weights, k per district, algorithm name → `methodology.html#targeting-engine` + API docs only
- `#targeting-engine` main path: max **one** collapsed **“Tune focus”** row (Border / Spending / Culture presets: **Hardline / Balanced / Turnout** — not raw percentages)

### Gamified progression (target session flow)

```
Browse Top 25 → Add to strike list → ARM STRIKE (2–4s ritual)
  → Map segment toggle lights up → Export / Share → Donate
```

Battle cards and simulator are **parallel context**, not gates.

---

## PR stack (unchanged order, with collision gates)

| PR | Title | Collision gate |
|----|-------|----------------|
| PR-1 | Demo feature store + schemas | No UI |
| PR-2 | FastAPI cluster service | No UI |
| PR-3 | Node job bridge | No public counters added |
| **PR-4** | **Targeting UI** | **Must pass UX checklist below** |
| **PR-5** | **Map segment overlay** | **Must pass map contract above** |
| PR-6 | Simulator footnote hook | Footnote only, capped multiplier |
| PR-7 | Unified export | Extends existing export, no new section title war |
| PR-8 | Admin commit run | API key only |
| PR-9 | Methodology transparency | Off main path |

---

## PR-4 — Targeting UI (exact copy & structure)

### Section header (`#targeting-engine`)

```html
<h2>STRIKE SEGMENTS</h2>
<p class="subtitle">Load outreach ranges for the districts on your strike list.</p>
```

Retire public-facing string **“PYTHON VOTER TARGETING ENGINE”** in `index.html`. Keep “Python” in methodology and admin only.

### Panel A — Input (always visible)

| Element | ID / class | Copy |
|---------|------------|------|
| Summary line | `#targeting-input-summary` | `{n} targets · {districts} districts` |
| Empty state | `#targeting-empty` | **“Your strike list is empty. Add targets from Most Wanted, then arm your strike.”** |
| CTA link | — | **“Go to Most Wanted →”** (`#most-wanted`) |
| Primary input label | — | **“Using your strike list”** |
| Alt input (collapsed) | `#targeting-use-top25` | **“Use full Top 25 instead”** |

### Panel B — Run

| State | Button label | Helper text |
|-------|--------------|-------------|
| Idle (has targets) | **ARM STRIKE** | **“Segments voters in range for your districts.”** |
| Running | **ARMING…** (disabled) | **“Loading {CD-ID}…”** (rotate district codes) |
| Complete | **RE-ARM** | **“{n} segments · {voters} voters in range”** |
| Demo fallback | **ARM STRIKE** + badge | Badge: **“DEMO MODE”** |
| Unverified | **ARM STRIKE** (disabled) | **“Verify with $47+ to arm your strike.”** |

**Progress:** thin indeterminate bar + district name flash. **No** step list mentioning KMeans.

### Panel C — Results (after complete)

| Column | Header |
|--------|--------|
| 1 | **Segment** |
| 2 | **Voters in range** |
| 3 | **Hit** |
| 4 | **District** |

Row click → explain panel:

```
BORDER HAWKS — IN-08
12,400 voters in range · Hit: HOT
• Primary turnout upside in this segment
• Strong border alignment vs district median
• Linked to your target: Larry Bucshon
```

**Actions (right-aligned):**

| Button | Label | Notes |
|--------|-------|-------|
| Map | **SHOW ON MAP** | Sets `#map-segments-btn` pressed + scroll to `#battle-map` |
| Export | **EXPORT SEGMENTS** | CSV; same donor gate as strike export |
| Print | **PRINT BRIEF** | Reuse `exportStrikeListPrint` pattern |
| Clear | **CLEAR ARM RUN** | Clears run only; confirm: **“Clear segment overlay? Your strike list stays.”** |

### Collapsed advanced — Tune focus

| Preset | Maps to weights |
|--------|-----------------|
| **Hardline** | border 40%, spending 25%, culture 20%, establishment 10%, redistricting 5% |
| **Balanced** | methodology defaults (30/25/20/15/10) |
| **Turnout** | border 20%, spending 15%, culture 15%, establishment 10%, redistricting 10%, primaryPropensity boost |

Label: **“Tune focus”** with chevron. **Closed by default.**

### Toast messages

| Event | Toast |
|-------|-------|
| Arm complete | **“Strike armed: {n} segments ready.”** |
| Map shown | **“Segment overlay on — your districts highlighted.”** |
| Demo | **“Demo segments loaded — connect live API for production arm runs.”** |
| Clear run | **“Arm run cleared. Strike list unchanged.”** |

### PR-4 acceptance checklist

- [ ] Default input is strike list; empty list blocks arm
- [ ] No new hero counter on page
- [ ] No “KMeans” / “cluster” on main path (segments only)
- [ ] ARM STRIKE completes perceived flow in &lt;5s (or shows progress)
- [ ] Clear arm run does not touch strike list, battle cards, or simulator slider
- [ ] Unverified donor sees disabled arm + same gate copy as strike list
- [ ] Section title is **STRIKE SEGMENTS**, not PYTHON ENGINE

### PR-4 files

- `index.html` — restructure `#targeting-engine`
- `js/targeting-engine.js` — new module
- `js/main.js` — remove or deprecate `simulatePythonRun` button wiring
- `styles.css` — `.targeting-*`, `.hit-hot`, `.hit-warm`, `.demo-badge`

---

## PR-5 — Map segment overlay (exact legend & behavior)

### New map control

```html
<button type="button" id="map-segments-btn" class="map-tool-btn"
  aria-pressed="false" title="Show outreach segments from last arm run">
  Segments
</button>
```

Place **after** Forecast, **before** Share state / Refresh.

### Legend additions (`cd-map-legend`)

Only visible when `aria-pressed="true"` OR when a completed run exists (show count either way):

```
[hatched dot] Segments armed ({segmentDistrictCount} districts)
```

Do **not** add segment count to seat-risk or strike-list legend items.

### `district-map.js` API

```js
setSegmentOverlay({ enabled, byDistrict })
// byDistrict: { "IN-08": { topSegmentLabel, voterCount, hitRating } }
```

### aria-live announcement

```
Segment overlay on — 3 districts from your arm run.
```

```
Segment overlay off.
```

### PR-5 acceptance checklist

- [ ] Segment purple hatch visible only when toggle on
- [ ] Gold strike borders still visible on overlap
- [ ] Orange risk and green secured unchanged
- [ ] Popup appends segment line; does not replace status
- [ ] Forecast + Segments can both be on (hatch stacks on forecast-colored base)
- [ ] Toggle off returns map to prior overlay state
- [ ] `SHOW ON MAP` from PR-4 sets toggle and scrolls user to map

### PR-5 files

- `js/district-map.js` — overlay styles, `setSegmentOverlay`
- `index.html` — button + legend row
- `serve.mjs` — optional `clusterOverlay` in `/api/map-state` when run committed

---

## API summary (abbreviated)

See prior plan for full schemas. Key endpoints:

- `POST /api/targeting/run` — body `{ strikeList, preset: "balanced" | "hardline" | "turnout" }`
- `GET /api/targeting/run/:jobId`
- `PUT /api/targeting/runs/:jobId/commit` — admin; promotes to map-state overlay

Public responses use **segments** vocabulary:

```json
{
  "segments": [
    { "id": "alpha", "label": "BORDER HAWKS", "cdId": "IN-08", "voterCount": 12400, "hitRating": "HOT", "explain": ["..."] }
  ]
}
```

---

## Red-line review (required before merge PR-4 / PR-5)

Answer **No** to any of these → block merge:

1. Does targeting auto-modify strike list?
2. Does targeting add a hero-level counter competing with seat risk / primary targets?
3. Does main-path UI mention KMeans, sklearn, or feature vectors?
4. Does segment overlay recolor entire districts opaque (hiding PVI)?
5. Does Clear arm run clear strike list or battle cards?
6. Does simulator slider change cluster math live on every input event?
7. Is strike list **not** the default arm input?

---

## Rollout recommendation

1. **PR-1 + PR-3** with static `demo-complete.json` manifest
2. **PR-4 + PR-5** together (UI worthless without map payoff)
3. **PR-6–9** follow

**First shippable slice:** User with strike list → **ARM STRIKE** → **SHOW ON MAP** → purple hatch on their districts → **EXPORT SEGMENTS**. Everything else is enhancement.

---

## Reference: current stub to remove

Replace `simulatePythonRun()` / **SIMULATE PYTHON RUN** in `index.html` when PR-4 lands. Until then, stub remains behind feature flag `window.RINX_USE_SEGMENT_UI = false` if incremental deploy needed.