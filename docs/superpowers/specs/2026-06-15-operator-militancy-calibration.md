# Operator rhetoric bounds — 2026 calibration, 2028–2030 deployment

**Date:** 2026-06-15 (revised)  
**Status:** Binding framework · 2026 weights are **instruments**, not permanent caps  
**Horizon:** Campaign 1 → **2028 GOP primaries**; sustain through **2030** accountability cycle  
**Scope:** Operator-path rhetoric. Legacy path unchanged. RINX targets **named primary opponents** under FEC independent-expenditure rules — not a substitute for immigration or civilizational panic framing.

---

## 1. Purpose

Establish the **bounds of political rhetoric** RINX will use and measure — not as positioning exercise, but as infrastructure for a primary-fight communications environment that will almost certainly exceed 2026 intensity by 2028–2030.

2026 is the **calibration window**: cohorts, weights, bounce metrics, FINISH share rates.  
2028–2030 is the **deployment window**: rhetoric scope expands as the primary battlefield does.

The Musk migrant-crime corpus (2024–2026) is a **reference point on the public denunciation spectrum**, not the ceiling RINX should design against.

---

## 2. Temporal model

| Phase | When | Rhetoric function |
|-------|------|-------------------|
| **Calibrate** | 2026–mid-2027 | A/B arms, role inference, FINISH variants, militancy weights — measure what operators retain and share |
| **Escalate** | Late 2027–2028 primary season | Re-weight toward higher denunciation tiers **if metrics support**; primary opponent class language normalizes in America First primary space |
| **Sustain** | 2028–2030 | Hold operator TAM; legacy munitions-buyer path stable; ontology swap prep for Campaign 2 (see `CAMPAIGN-MODES.md`) |

**Expectation:** Public political rhetoric in 2028–2030 will be **broader in scope** than 2026 — more totalizing conflict framing, stronger opponent-class language, higher platform amplification of accountability narratives. RINX must be built to **shift register without rewrite**, via config weights and campaign-mode bundles.

---

## 3. Denunciation ladder (reference spectrum)

Observed high-reach denunciation patterns (including Musk on migrant crime, 2024–2026):

| Tier | Pattern | Primary-season analogue (RINX-relevant) |
|------|---------|----------------------------------------|
| **L0** | Institutional | FEC, methodology, endorsements (legacy path) |
| **L1** | Policy emergency | Primary accountability crisis; RINO class as systemic failure |
| **L2** | Named target | Specific incumbent/challenger; CD-scoped IE packet |
| **L3** | Opponent-class | TRAITOR / ENEMY / betrayal framing on **political** class |
| **L4** | Kinetic agency | STRIKE, FIRE FOR EFFECT, converging fire — diegetic ops metaphor |
| **L5** | Civilizational stakes | Existential primary framing (“clean house,” movement survival) |
| **L6** | Violence-adjacent | Choice-to-violence lines, riot-adjacent posts |

**Musk migrant-crime band (2024–2026):** L3–L6 on **out-group** subject matter.  
**2028 primary fight (projected):** L2–L5 on **named political opponents** becomes baseline public speech in America First primary media — larger scope than 2026, still distinct from ethnic collective guilt.

---

## 4. RINX bounds — immutable vs expandable

### 4.1 Immutable (compliance + architecture)

| Bound | Reason |
|-------|--------|
| No candidate coordination | FEC independent expenditure only |
| Aggregated segments on public site | No voter PII |
| Named opponents / CDs in IE artifacts | Legal and evidentiary discipline |
| **L6 hard block** | Violence-adjacent choice rhetoric — platform, press, and FEC risk regardless of cycle |
| Legacy path L0–L1 | Munitions-buyer gradient; face-saving metric |

### 4.2 Expandable by cycle (config, not rewrite)

| Surface | 2026 calibration | 2028–2030 deployment (projected) |
|---------|------------------|----------------------------------|
| Operator FIND CTA | Weighted experiment; 60% `name_target` | Re-weight toward L3 arms (`find_traitors`, `identify_enemy`) if operator retention + FINISH share hold |
| In-console FINISH | L4 kinetic metaphor | Maintain; add agentic video FINISH when provider selected |
| Public FINISH share | L1–L2 gravitas (§16 cringe test) | Loosen toward L2–L3 **only** if chair-forward / spouse-forward tests pass at scale |
| Hero permission arc | `WE DON'T ASK PERMISSION` | Sustain or escalate to L5 movement-survival copy in late primary |
| Ontology swap | `campaignMode: primary-2028` | Campaign 2 general-election rhetoric bundle (2030+) |

**Principle:** Under-index **collective guilt on wrong subject matter** (out-group crime waves). Do **not** under-index **primary opponent-class denunciation** relative to where 2028 discourse is headed — that is the product's job.

---

## 5. 2026 implementation (calibration instruments)

Current shipped weights — **revisit before 2028 primary advertising season**:

### FIND CTA (`agency-ab.js`)

| Role | `find_traitors` | `identify_enemy` | `name_target` |
|------|-----------------|------------------|---------------|
| default / unset | 34% | 33% | 33% |
| operator (2026) | 15% | 25% | 60% |

### FINISH variant (`agency-ab.js`)

| Role | sector_brief | shooter_card | ie_receipt |
|------|--------------|--------------|------------|
| operator (2026) | 30% | 50% | 20% |

These are **labeled experiments**. Escalation to higher L3/L4 FIND arms in 2028 is the default expectation if 2026 data shows operator TAM growth without legacy donor collapse.

---

## 6. Decision criteria for 2028 re-weight

| Signal | Escalate operator rhetoric | Hold or soften |
|--------|---------------------------|----------------|
| `operator_find_under_60s` | High | Low |
| `operator_finish_share` | High | Low |
| `legacy_donate_no_find` | Stable | Collapsing |
| `bounce_3s` (legacy) | Stable | Spiking |
| `sort_default_rate` | Stable ~60–80% | Collapsing (face-saving broken) |
| Press / platform risk event | — | Any L6 adjacent headline tied to RINX copy |

---

## 7. Metrics

| Metric | Role |
|--------|------|
| `findCta` × `rinxRole` | Calibration → 2028 weight table |
| `operator_finish_share` | Shareable rhetoric ceiling probe |
| `role_set` / `role_upgrade_operate_link` | Operator TAM growth |
| `legacy_donate_no_find` | Munitions-buyer health |

---

## 8. References

- Campaign horizon: `docs/CAMPAIGN-MODES.md`
- Operator doctrine: `docs/superpowers/specs/2026-06-14-operator-doctrine-design.md`
- FINISH gravitas: `docs/superpowers/specs/2026-06-14-1a-agency-pinball-loop-design.md` §16
- Musk reference corpus: [Al Jazeera/PolitiFact Sept 2024](https://www.aljazeera.com/features/2024/9/29/whats-behind-recent-false-claims-about-immigrants-and-crime-in-the-us); [BBC Sept 2025](https://www.bbc.com/news/articles/c5y558r2r1qo)