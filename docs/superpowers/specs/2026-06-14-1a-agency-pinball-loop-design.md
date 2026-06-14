# 1A Agency Pinball Loop — Design Spec

| Field | Value |
|-------|-------|
| **Date** | 2026-06-14 |
| **Status** | Approved (brainstorming sign-off) |
| **Owner** | Principal / eng |
| **Repo** | `C:\dev\rinx` |
| **Replaces** | PR-queue UX thinking (PR-16.5, PR-17 not blocked; deferred) |

---

## 1. Executive summary

RINX is **First Amendment America First Agency** — a personal independent-expenditure console for voters who think the system is rigged. Not a broadcast PAC website. Not a CFG/JD brochure with donate buttons.

The UX is a **pinball attention loop**:

```
LAUNCH  →  FIND     (Permission to Aim)
BELL    →  FIX      (Permission to Fire)
JACKPOT →  FINISH   (Fire For Effect)
MULTIBALL → STACK   (Converging fire on same sectors)
```

**One product, two first-class paths** — not primary vs secondary audiences:

| Path | Who | What they get |
|------|-----|---------------|
| **Patron path** | Supporters of any age — oldheads, boomers, CFG-style donors welcome | Competence signal, live machine proof, one-click donate, more interactive value than CFG offers; **enjoy** without forced onboarding |
| **Shooter path** | Agency voters who want to aim and fire | FIND → FIX → FINISH → share Intel Packet / Playing Card |

Patrons fund the machine. Shooters *are* the machine. Both are welcome. Neither is rejected or hidden.

---

## 2. Design principles

1. **1–3 second attention budget** — every beat must flash, tick, or move. No philosophy above fold.
2. **Holy shit, not cool** — agency must be felt in the first session, not explained.
3. **Diegetic verbs** — UI names match loop beats: FIND grid, FIX map, FINISH card, EFFECT map.
4. **Fuck CSV** — jackpot is Intel Packet + Playing Card; CSV is ops underwear only.
5. **Dual path dignity** — donate rail always works; plunger never blocks patrons; shooters never wait on donate for first bell.
6. **Permission arc** — coarse attract copy → operable UI copy → FEC-safe body text.
7. **Signal not noise** — FIX map and EFFECT map are separate surfaces; never all layers on one canvas.

---

## 3. Language system

### 3.1 Loop verbs (public)

| Beat | Pinball | Primary copy | UI state copy |
|------|---------|--------------|---------------|
| FIND | Launch | FIND YOUR OPPONENT | TARGET ACQUIRED |
| FIX | Bell | Permission to Fire | FIX ON TARGET |
| FINISH | Jackpot | Fire For Effect | FIRE FOR EFFECT |
| STACK | Multiball | Converging fire | CONVERGING FIRE · N ELEMENTS ON TARGET |

Hero subline: **FIND · FIX · FINISH**

### 3.2 Permission arc

| Stage | Voice (attract) | UI (operable) |
|-------|-----------------|---------------|
| Entry | WHO DO YOU HATE (internal/attract only) | FIND YOUR OPPONENT |
| Post-FIND | Permission to Aim | TARGET ACQUIRED |
| FIX | Permission to Fire | FIX ON TARGET / ARM |
| FINISH | Fire For Effect | FIELD STRIP / OPEN INTEL |
| STACK | — | CONVERGING FIRE |

### 3.3 STACK copy (approved tone)

**Use:**
- CONVERGING FIRE
- N ELEMENTS ON TARGET — {CD}
- PARALLEL FIX — SAME SECTOR
- OTHERS FIXED HERE THIS WEEK

**Do not use:**
- "You're stacking with them"
- "Community" / "together" framing
- Soft social language on FINISH or STACK beats

### 3.4 Patron path copy

Patrons are **welcome**. Messaging must never imply age or engagement level is wrong.

- Donate rail: always visible, never gated behind FIND modal
- Optional depth: methodology, live counters, map as spectacle — **more than CFG gives**
- No forced plunger; skip is dignified, not "lite mode"

---

## 4. Surface architecture

### 4.1 Page layout (single `index.html` flow)

```
┌─────────────────────────────────────────────┐
│  DONATE RAIL (persistent — patron path)      │
├─────────────────────────────────────────────┤
│  HERO: competence + Permission to Aim       │
│  (soldiers video placement, counters)       │
├─────────────────────────────────────────────┤
│  FIND GRID — opponent faces / Most Wanted   │
├─────────────────────────────────────────────┤
│  FIX MAP — personal geographic lock-on      │
├─────────────────────────────────────────────┤
│  FIX PANEL — ARM, geography (collapsed)     │
├─────────────────────────────────────────────┤
│  FINISH — Playing Card + Intel Packet       │
├─────────────────────────────────────────────┤
│  EFFECT MAP — converging fire (STACK)       │
├─────────────────────────────────────────────┤
│  DONATE (post-jackpot — shooter conversion) │
└─────────────────────────────────────────────┘
```

### 4.2 FIND grid

- Opponent picker (existing Most Wanted enhanced list)
- First tap = plunger: bell + counter + FIX map flash
- No map required at FIND beat

### 4.3 FIX map (renamed from Battle/Strike map)

**Name:** FIX MAP — geographic lock-on during FIX beat.

**Shows only:**
- User's strike-list CDs
- Yellow personal borders
- Seat-risk counter driven by **user's** list

**Does not show:** PVI clutter + forecast + crowd overlay + simulator heat simultaneously.

**Lights when:** FIND complete (≥1 target on strike list).

### 4.4 EFFECT map

**Name:** EFFECT MAP — Fire For Effect sector view (STACK / multiball).

**Shows:**
- Crowd committed overlays on sectors overlapping user's fix
- Simulator heat (user $ × user list), only here
- CONVERGING FIRE copy

**Opens:** FINISH card stinger, explicit toggle, or post-jackpot — not default landing view.

**Default choice:** EFFECT MAP (approved pending; WAR MAP acceptable alias in code comments only).

### 4.5 Why FIX MAP not Strike Map

"Strike" signals FIND (who you picked). FIX map signals **where you fix fire** — correct act, correct noun. Diegetic AAA rule.

---

## 5. First-visit plunger modal

**Purpose:** LAUNCH for shooters — not tutorial, not patron gate.

```
┌──────────────────────────────┐
│     FIND YOUR OPPONENT       │
│     Permission to Aim.       │
│                              │
│   [ IDENTIFY TARGET ]        │
│                              │
│         skip →               │
└──────────────────────────────┘
```

| Rule | Behavior |
|------|----------|
| Frequency | Once per browser (`rinxPlungerSeen` localStorage) |
| Skip | Loads site normally; donate rail works; FIND grid above fold |
| CTA | IDENTIFY TARGET → focus/scroll FIND grid |
| Patron safe | Never blocks donate; wallet donors can ignore entirely |
| No tutorial | Zero bullets, zero "how Strike Segments work" |

---

## 6. FINISH artifact — Intel Packet + Playing Card

CSV is **not** the jackpot. Primary FINISH objects:

### 6.1 Playing Card (share face)

- Visual: Ace of Spades direction — black field, bone type, single blood-red accent
- Adversary photo as face card
- Headline: **FIRE FOR EFFECT — {CD}**
- One dominant number: voters in range
- HOT / WARM / COLD as rangefinder ticks (not table columns)
- CTA: **SHARE ON X** — auto-render 1200×675 OG image
- Designed to be posted, not filed

### 6.2 Intel Packet (field-strip face)

- Flip or expand from Playing Card
- Precincts, counties, linked targets, HitMode, channel
- Tone: fresh kill ready to field-strip — not trophy case
- CTA: **FIELD STRIP** or **OPEN INTEL**
- Print: styled PDF/intel view — not raw browser print of CSV

### 6.3 CSV / ops download

- Label: small, secondary — "Ops download"
- Available under Intel Packet for field ops nerds
- Never primary CTA on FINISH

---

## 7. Paywall placement

| Free (category shock / patron spectacle) | Paid (live ammunition) |
|------------------------------------------|-------------------------|
| FIND opponents, strike list | Live NC voter-file ARM |
| FIX map personal layer | Full Intel Packet download |
| Strike Card **preview** | Persistence / verified identity |
| EFFECT map view (read) | Export-grade walk lists |

Agency is not paywalled. **Ammunition grade** is what verification funds.

Current code may gate strike list / ARM / export — audit and align to this table in implementation.

---

## 8. Donate placement

| Position | Audience | Role |
|----------|----------|------|
| Top persistent rail | Patrons | One-click; friction destroyed for giving |
| Post-FINISH | Shooters → patrons | "Fund live ammunition" after jackpot tasted |

Hero headline is **agency**, not donate. Both rails coexist — Tinder model (engage first, monetize layered).

---

## 9. Attention loop (timing targets)

| Time | Beat | Feedback |
|------|------|----------|
| 0.0s | Landing | Hero competence OR plunger |
| 0.5s | FIND | Tap face → bell + counter + FIX map flash |
| 1.5s | FIX | ARM → segments slam in |
| 3.0s | FINISH | Playing Card drops → SHARE |
| optional | STACK | EFFECT map stinger — converging fire |
| any | Patron | Donate rail — no FIND required |

Optional Phase 2: pinball chime on FIND tap (respect `prefers-reduced-motion`).

---

## 10. Implementation phases

### Phase 1 — Loop skeleton (ship first)

1. Copy system: FIND · FIX · FINISH + permission arc
2. Plunger modal (skippable, patron-safe)
3. Hero restructure: agency headline, donate demoted from hero text
4. FIND grid prominence
5. FIX MAP reframe (personal layer only; rename in UI)
6. Bell feedback on FIND tap (counter animation + map flash)

### Phase 2 — Jackpot

7. Playing Card component (static HTML/CSS first)
8. Intel Packet expand/flip
9. Share-on-X image generation (canvas or serverless)
10. FIELD STRIP / OPEN INTEL CTAs replace PRINT OPS BRIEF prominence
11. Paywall audit per §7

### Phase 3 — Multiball + conversion

12. EFFECT MAP (separate from FIX MAP)
13. STACK copy + converging-fire animation
14. Simulator heat wired to EFFECT MAP only
15. Post-FINISH donate CTA

### Out of scope

- PR-16.5 crowd merge algorithm
- PR-17 event plane
- nocoDB staff UX
- Full soldiers video production (hero placement spec only)
- Backend schema unless share URLs need tokens

---

## 11. Success metrics

| Metric | Path | Signal |
|--------|------|--------|
| Donate without FIND | Patron | Wallet path healthy |
| FIND → FIX < 60s | Shooter | Bell rings |
| FINISH share click | Shooter | Jackpot viral |
| Return + second FIND | Shooter | Category stickiness |
| Donate after FINISH | Crossover | Shooter funds ammo |
| Time-on-site + donate, no FIND | Patron | "More than CFG" spectacle works |

---

## 12. Technical touchpoints (existing code)

| Area | Files |
|------|-------|
| Strike list / FIND | `js/main.js`, Most Wanted section `index.html` |
| FIX / ARM | `js/targeting-engine.js` |
| Maps | `js/district-map.js`, `js/lazy-bundles.js` |
| Ops export (replace prominence) | `targeting-engine.js` `buildOpsPackageCsv`, print handlers |
| Simulator | `js/main.js`, `js/rinx-features.js` |
| Donate / verify | `js/main.js`, Anedot return params |

---

## 13. Approval record

- **2026-06-14:** Principal approved design after brainstorming session.
- **Correction incorporated:** Patron path (all ages, oldheads welcome) is first-class — not tolerated secondary audience. RINX offers more than CFG; patrons **enjoy** without forced shooter loop.
- **Open default:** EFFECT MAP naming for STACK surface (no objection raised).

---

## 14. Next step

Invoke **writing-plans** skill to produce implementation PR DAG from Phase 1 → 3.

---

## 15. Red-team amendments (2026-06-14 session 2)

Principal responses to challenged assumptions — incorporated below.

| # | Assumption | Resolution |
|---|------------|------------|
| 1 | Theater of agency | **Accepted interim.** OK while building; **eliminate by end of Summer 2026** via PR-17 identity + aim linkage. |
| 2 | STACK empty without 16.5 | **Confirmed risk.** EFFECT MAP needs signal (16.5 lite, commits, or honest empty-state). |
| 3 | One page / one loop | **Split by form factor.** Mobile → Tinder reflex (one-thumb). Desktop → divergent, fuller FIX MAP + Intel. Oldheads → binary **LEGIT \| NOT LEGIT** → donate; category irrelevant until ~2034 for them. |
| 4 | NC-only | **Temporary.** 2028 primaries horizon; national ingest or fail — not a UX blocker now. |
| 5 | One design fits all | **A/B infra** serves TAM segments; converge on winners. |
| 6 | Patrons want more | **Some won't** — that's Oldhead pipeline; welcome, not upsell. |
| 7 | Donor gender | **~96% men** (66/33 if breakout). ~4% women-exclusive → push spouse/BF to donate. Design for male shooter; patron gravitas for proxy donors. |
| 8 | Share cringe | **Unresolved — see §16.** Legit red-team risk; design framework required before Phase 2 FINISH ships. |
| 9 | CSV | **Nobody wants CSV.** FINISH = actionable packet for **local actors who never talk to us** → **Authoritative Domain** (Google for politics), not PAC export. |
| 10 | Free ARM abuse | **Defer** — edge case; roadmap later. |
| 11 | www vs Studio moat | **May be correct** — www = acquisition; engine = moat. |
| 12 | Patron revenue weight | **Agreed** — patron metrics ≥ shooter metrics in priority. |
| 13 | CFG comparison | **Win on apparent sophistication** for $10k–$100k+ donors; depth optional/delegated. |
| 14 | 2026 cycle | **2026 general endorsements yes** (add more if useful). **2026 GOP primaries no** — 96% complete, irrelevant. |

### 15.1 Platform divergence

| Surface | Shooter (younger / mobile) | Patron (older / desktop) |
|---------|---------------------------|--------------------------|
| Entry | Swipe/tap FIND, minimal copy | LEGIT scan: FEC, counters, endorsements, methodology |
| Loop | Tinder-compressed beats | Donate rail; optional depth |
| FINISH | A/B: card vs packet | Sector Brief / gravitas packet |
| Decision | Holy shit → share | LEGIT → donate (binary) |

### 15.2 A/B testing (binding)

- Assign variant via `rinxDonateVariant`-style bucketing extended to **layout / FINISH / hero** cohorts.
- Segment by: device, entry path, donor verify state, gift size band (when known).
- Converge on conversion: donate, FIND→FINISH, save/forward, return visit.

### 15.3 Theater elimination deadline

By **2026-09-30**: Anedot webhook + donor identity + strike-list snapshot + action log (PR-17 minimum) so "my aim + my money" is data-linked, not narrative-only.

---

## 16. FINISH cringe framework (#8 — stress-test focus)

**Problem:** Playing Card + FIRE FOR EFFECT + Ace-of-Spades share may read as **LARP / edgelord / performative** — especially public X post. **Cringe is death.** Holy shit in private; cringe in public.

### 16.1 What reads cringe vs operator

| Cringe (death) | Operator (holy shit) |
|----------------|----------------------|
| Literal playing card, crosshairs on face | County elections office / AP wire gravitas |
| "I destroyed…" donor ego on image | Sector + numbers; no donor gamertag |
| Combat LARP headline on share image | "NC-11 · Primary accountability packet" |
| Discord / meme typography | NYT/NRO-document typography discipline |
| Public X flex | Private forward to chair / spouse |

**Test:** Would a 58yo county GOP chair pin this to corkboard? Would wife forward to husband without embarrassment?

### 16.2 Three FINISH approaches (A/B candidates)

| Variant | Name | Primary CTA | Share | Audience |
|---------|------|-------------|-------|----------|
| **A** | **Sector Brief** (recommended default) | SAVE / PRINT / FORWARD | Pre-written neutral copy; image looks like official brief | Patrons, operatives, mega-donor delegate |
| **B** | **Shooter Card** | SHARE | Tighter visual, mobile; palette discipline only — **no literal ace/card trope** | Young male mobile |
| **C** | **IE Receipt** | CONFIRM | FEC-adjacent gravitas — trade confirm, not trophy | $10k+ LEGIT path |

**Recommendation:** Ship **Sector Brief as default FINISH** (Authoritative Domain). Card aesthetic as **mobile A/B only**. X share tertiary to **save / forward / print**.

### 16.3 Authoritative Domain (#9 integration)

FINISH packet must be **actionable without contacting RINX**:

- Precinct walk order, HOT contacts, district binding, target binding
- Format local actors already forward (PDF, single-page brief, QR to immutable snapshot URL)
- Becomes the artifact county ecosystem passes hand-to-hand — **Google for politics**, not CSV settle

### 16.4 Memetics — accepted constraint (principal)

**You cannot engineer memetics.** #8 (cringe) is the hardest challenge **forever**. Accept it.

- Do not sandbag FINISH for marginal safety.
- **High risk = high reward.** Target is interplanetary category change (xAI / SpaceX ambition), not county-chair pin optimization alone.
- Ship bold variants; A/B measures; culture selects. Failure is acceptable.

### 16.5 Agentic FINISH — video as cringe solver (NOTE 1)

Static Playing Card may cringe; **agentic video recap** may not — motion-picture production reads differently than meme image.

| Layer | Role |
|-------|------|
| **Static** | Sector Brief, Shooter Card, IE Receipt — A/B portfolio (all stay in play) |
| **Agentic video** | Post-FINISH personalized recap: sector, numbers, target framing, soldiers-grade production value — generated from session data |
| **Pipeline** | Session → prompt template → video gen → share asset; iterate on output quality, not memetic prediction |

**Imagine / video constraints:** Real incumbent likeness = reference-first, FEC/compliance copy reviewed; numbers from API truth only (code-verified overlays per imagine skill).

**Phase 2:** static FINISH ships first (fast). **Phase 2c:** agentic video FINISH as high-risk jackpot — primary share candidate if quality clears bar.

### 16.6 Phase 2 gate (revised)

No longer block bold FINISH on cringe pre-test. Ship parallel variants + measure forward/share/donate. Agentic video is the long-arc #8 attack, not retreat to beige PDFs.

---

## 18. Failure-as-signal loop (principal)

**Failure is not terminal. Failure is a signal to correct.**

**Failure is more valuable than success.** Absolute success happens once. Failure happens N times — and N is the dataset.

Compatible with high-risk / category-change ambition (xAI, SpaceX). Rockets explode → next iteration. FINISH variant cringes → kill variant, amplify winner. Not: play safe pre-launch. Not: abandon category on first miss. Not: fear repetition of failure — **failure is the repeating experiment; success is the singularity at the end.**

### 18.0 Valuation principle

| Outcome | Cardinality | Value |
|---------|-------------|-------|
| **Failure** | N (many) | High — each failure is a labeled data point: what not to do, what to mutate, what the market rejected |
| **Absolute success** | 1 (once) | Terminal for that experiment — category breaks, loop closes, scale begins |

**Implication for RINX:** Optimize for **failure throughput** (ship variants fast, measure, correct) not failure avoidance. A/B infra is not optional polish — it is the **N-times engine**. Agentic FINISH, coarse copy, Playing Card, agentic video — each is a failure candidate until one isn't.

### 18.1 What counts as signal

| Signal | Failure indicator | Correction |
|--------|-------------------|------------|
| A/B variant | Low donate / high bounce / no FINISH completion | Retire or mutate variant |
| FINISH share | Save/forward &lt; threshold; public share cringe | Shift mix (brief vs card vs video) |
| Agentic video | Low completion / moderation block | Prompt/template fix; not abandon video |
| EFFECT MAP empty | Zero converging fire | 16.5 lite or copy fix ("BE FIRST") |
| Theater of agency | No aim↔money link by Summer 2026 | Accelerate PR-17 |
| Patron LEGIT | Donate without scroll | Hero/gravitas adjust |
| Shooter loop | FIND→FINISH drop-off | Collapse beats (mobile) |

### 18.2 Correction cadence

- **Fast** (days): copy, A/B weights, FINISH variant mix, plunger on/off
- **Medium** (weeks): mobile/desktop divergence, agentic template, EFFECT MAP signal
- **Slow** (months): PR-17, national ingest, Studio moat — structural

### 18.3 What we do not correct toward

Marginal PAC safety, CFG brochure parity, or pre-emptive cringe avoidance that kills category break. Correct **execution**, not **ambition**.

---

## 17. Revised implementation priority

1. **Phase 1** — Loop skeleton + platform divergence hooks + A/B bucketing + Oldhead LEGIT anchor (FEC, endorsements, sophistication signals)
2. **Phase 2** — **Sector Brief** FINISH (not literal Playing Card first) + Intel Packet + forward/print
3. **Phase 2b** — A/B Shooter Card / IE Receipt + share experiments
4. **Phase 3** — EFFECT MAP + 16.5 signal minimum + PR-17 theater elimination
5. **Summer 2026** — PR-17 closes aim↔money loop