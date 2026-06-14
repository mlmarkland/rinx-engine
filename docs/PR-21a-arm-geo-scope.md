# PR-21a — Donor ARM County/Precinct Scope + Adaptive Floor

| Field | Value |
|-------|-------|
| **Status** | **21a-1 through 21a-6 shipped** (2026-06-13) — precinct rollup, geography, adaptive floor, relative hit, www panel, methodology |
| **Depends on** | PR-16 polish (shipped), PR-20c segment engine geo (shipped) |
| **Parent design** | [PR-20c-21-targeting-geo-design.md](./PR-20c-21-targeting-geo-design.md) |
| **Unlocks** | Field-ready donor ARM in sparse CDs (e.g. NC-03); staff/donor geo parity |
| **Explicitly not in scope** | PR-21b COI presets · PR-21c state stubs · map draw · PR-21 1Password |

---

## 1. Problem statement

Donor ARM on `www.rinx.win` is **CD-only**:

- `buildArmPayload()` sends `districts` from strike list + fixed `minPrimaryPropensity: 0.35`
- `aurora_features.py` clusters at **VTD** grain (internal, not donor-facing)
- Segment cards show label / voters / hit / CD — no county or precinct context
- Studio (`ops.rinx.win`) already supports CD → county → precinct with the same filter DSL vocabulary

**Observed failure mode:** NC-03 at fixed 0.35 floor → ~1 segment · ~1,559 voters (collapse). Staff would scope to Greene/Sampson counties; donor cannot.

**Goal:** Same geo vocabulary as Studio, optional on donor path, with adaptive floor so sparse districts still produce usable segment pools.

---

## 2. Goals and non-goals

### Goals

| # | Goal |
|---|------|
| G1 | Donor may optionally narrow ARM to counties and/or precincts within strike-list CDs |
| G2 | ARM clusters at **precinct** aggregate grain (public label), not VTD |
| G3 | **Adaptive propensity floor** per CD when `minPrimaryPropensity` is null |
| G4 | Segment response is **county-first** with `topPrecincts` for explain/export |
| G5 | **CD-relative HOT/WARM/COLD** fallback when absolute HOT count &lt; 2 |
| G6 | Shared geo keys: `(state, county_desc, precinct_abbrv)` — same as Segment Engine |
| G7 | Public geo meta for www pickers (no staff key) |

### Non-goals (PR-21a)

- COI / geo presets on donor path (PR-21b)
- Map click-to-select geography
- VTD picker on donor path (staff advanced only)
- Changing strike-list or battle-card semantics
- New hero counters on www
- Per-user donor auth (still verified-donor gate only)
- Multi-state ARM beyond NC live registry

---

## 3. Current state (as-built)

| Layer | Today | Gap |
|-------|-------|-----|
| `js/targeting-engine.js` | CD from strike list; `minPrimaryPropensity: 0.35` hardcoded | No geography object; no adaptive floor |
| `ClusterRunRequest` (`main.py`) | `districts`, `options` only | No `geography` block |
| `aurora_features.py` | VTD rollup SQL | Must add precinct rollup path for ARM |
| `cluster.py` | Fixed floor filter; VTD/demo rows | No adaptive floor, no county-first payload |
| `segment_engine.py` | Precinct filters + `build_meta().countiesByCd` | Staff-key only meta |
| Studio `StepGeography.tsx` | CD / county / precinct UX | Reference implementation for donor |
| Public map overlay | CD-level hatch from committed jobs | Unchanged; segments still CD-scoped on map |

---

## 4. Design thesis (unchanged)

**Compute fine, present coarse, filter at the right grain.**

```
Voter SQL (PR-12 CTE)
    → Precinct aggregates (ARM clustering unit)
    → County-first segment cards (donor UI)
    → CD overlay on battle map (unchanged z-order)
```

Canonical keys:

- **Precinct:** `(NC, county_desc, precinct_abbrv)`
- **VTD:** internal only; never primary donor label

---

## 5. Donor UX — www Strike Segments

### 5.1 Default path (unchanged)

Strike list → **ARM STRIKE** → results. No extra steps for donors who do not expand geography.

### 5.2 Optional “Narrow geography” panel

Add a collapsed `<details>` sibling to **Tune focus** (same quarantine pattern — not on main ritual path):

```
<details id="targeting-geo-panel">
  <summary>Narrow geography (optional)</summary>
  ...
</details>
```

**Behavior:**

1. **Scope lock:** Geography may only narrow within CDs already implied by strike list. If user changes strike list, prune invalid counties/precincts.
2. **CD chips (read-only):** Show resolved CDs from strike list (not editable — strike list is law per `targeting-engine-plan.md`).
3. **County multi-select:** Options = union of `countiesByCd[cd]` for resolved CDs. Source: public meta (§7).
4. **Precinct textarea:** `COUNTY|PRECINCT` per line (same parser semantics as Studio). Requires ≥1 county selected.
5. **Validation:** At least one of `{counties, precincts}` or empty (= full CD). Never send geography block when empty.
6. **Preview hint (client-only):** “Scoping to N counties” — no live count call on www (avoid extra API surface); optional later.

**Copy rules:**

| Use | Avoid |
|-----|-------|
| Narrow geography | Draw on map |
| Voters in range | Precinct aggregate |
| Greene, Sampson counties | VTD codes |

### 5.3 Results panel enhancements

On row click / explain panel, append geography block when present:

```
Counties: GREENE (41%), SAMPSON (32%)
Top areas: Greene · Arba (444 voters) · Sampson · …
```

Table columns stay: Segment · Voters in range · Hit · District (no new hero counter).

### 5.4 Ops export / print brief

Extend CSV/print segment section with county list + top 3 precincts per segment (same fields as API `geography`).

### 5.5 Persistence

- `localStorage.rinxArmGeography` — optional scope for repeat ARM runs
- Cleared by **CLEAR ARM RUN** (alongside job id)
- Not synced across devices (acceptable v1)

---

## 6. API design

### 6.1 `POST /v1/cluster/run` — extend request

```json
{
  "strikeList": [29],
  "preset": "balanced",
  "districts": ["NC-03"],
  "geography": {
    "state": "NC",
    "counties": ["GREENE", "SAMPSON"],
    "precincts": [{ "county": "DUPLIN", "precinct": "ALBE" }]
  },
  "linkedByDistrict": { "NC-03": [{ "name": "Gregory Murphy", "upset": 0.72 }] },
  "options": {
    "kPerDistrict": 4,
    "minPrimaryPropensity": null,
    "featureSource": "aurora"
  }
}
```

| Field | Rules |
|-------|-------|
| `geography` | Optional. Omit = full CD (today’s behavior). |
| `geography.counties` | Uppercase NC county names; must ⊆ counties in requested `districts` |
| `geography.precincts` | `{county, precinct}` pairs; county must match registration file |
| `minPrimaryPropensity` | `null` → adaptive (§6.3). Number → explicit override (analyst/debug). |
| `districts` | Still required; geography cannot introduce new CDs |

**Validation errors (400):**

- County not in CD
- Precinct county mismatch
- Empty geography object with invalid keys
- Geography for non-live state

### 6.2 Response — county-first segments

Add to each segment (backward compatible — new fields optional for old clients):

```json
{
  "id": "nc_03_alpha",
  "label": "PRIMARY FIGHTERS",
  "cdId": "NC-03",
  "hitRating": "WARM",
  "hitRatingMode": "absolute",
  "voterCount": 4440,
  "geography": {
    "counties": [
      { "county": "GREENE", "voterShare": 0.41, "precinctCount": 3 }
    ],
    "topPrecincts": [
      {
        "county": "GREENE",
        "precinct": "ARBA",
        "precinctDesc": "ARBA",
        "voterCount": 444,
        "primaryFighterPct": 22.5
      }
    ]
  },
  "featureMeta": { "gopLoyaltyTier": "MED", "propensityTier": "LOW" }
}
```

| Field | Purpose |
|-------|---------|
| `hitRatingMode` | `absolute` or `relative` (§6.4) |
| `geography.counties` | Sorted by voter share desc |
| `geography.topPrecincts` | Max 5 per segment for donor explain |
| `featureSet` / `bandSchemaVersion` | Already on job root — pin on job row |

### 6.3 Adaptive propensity floor (per CD)

Before KMeans, for each CD’s precinct rows:

```
global_cap = 0.35
k = options.kPerDistrict (default 4)
coverage_target = 0.15  # 15% of CD voters in filtered pool

district_p25 = 25th percentile of precinct mean primaryPropensity in CD
floor_for_coverage = lowest p such that filtered precincts cover >= coverage_target of CD voters
                   (or include >= k precincts, whichever is more permissive)

floor = min(global_cap, max(district_p25, floor_for_coverage))

If surviving precincts < k: lower floor toward district_p10 until k precincts or p10 reached.
If still empty: fall back to all precincts (current cluster_district behavior).
```

**www default:** send `minPrimaryPropensity: null` (not `0.35`).

### 6.4 Relative hit overlay (ARM only)

After segments built with absolute `hit_rating()`:

```
If count(hitRating == HOT) < 2 in CD:
  Re-label hitRating using CD-relative quartiles on priorityScore
  Set hitRatingMode = "relative"
Else:
  hitRatingMode = "absolute"
```

Segment Engine preview/pull keeps **absolute voter-level** bands only — no relative mode.

### 6.5 Public meta — new endpoint

```
GET /v1/public/arm/meta
```

No auth. Returns geo picker subset only:

```json
{
  "ok": true,
  "state": "NC",
  "congressionalDistricts": ["01", "02", "..."],
  "countiesByCd": { "03": ["GREENE", "DUPLIN", "..."], "...": [] },
  "precinctLabel": "Precinct",
  "geoHelp": "Select counties within your strike-list districts. Precinct: COUNTY|PRECINCT per line."
}
```

**Implementation:** Factor `build_arm_public_meta()` from `segment_engine.build_meta()` — no elections, feature fields, or studio caps. Cache `Cache-Control: public, max-age=86400` (county/CD map changes only on ingest).

**www (binding — principal 2026-06-12):** **Live fetch** `GET /v1/public/arm/meta` once on `targeting-engine.js` init. Ship an **embedded static NC county fallback** in the www bundle (`data/nc-counties-by-cd.json` or equivalent) used only when the API call fails — not the primary path.

---

## 7. Backend implementation plan

### 7.1 New module: `precinct_features.py`

- Reuse PR-12 `voter_scored` CTE pattern from `voter_features_sql.py` / `aurora_features.py`
- `GROUP BY cd_num, county_desc, precinct_abbrv` with `HAVING COUNT(*) >= minUnitVoters` (30)
- Apply geography WHERE clauses (same helpers as `segment_engine._geo_where_clauses`)
- Output rows compatible with `cluster.py` `FEATURE_COLS` + `voterCount` + county/precinct metadata

### 7.2 `aurora_features.py`

- Keep VTD path for backward compat one release OR switch ARM exclusively to precinct loader
- **Decision:** PR-21a switches `load_features_for_districts()` to precinct rollup when `featureSource=aurora`

### 7.3 `cluster.py`

| Function | Change |
|----------|--------|
| `load_features_for_districts` | Accept optional `geography` dict; pass to SQL loader |
| `compute_adaptive_floor(rows, k)` | New — §6.3 |
| `cluster_district` | Use adaptive floor; attach member county/precinct breakdown |
| `build_segment_geography(members)` | New — county shares + topPrecincts |
| `apply_relative_hit_overlay(segments, cd_id)` | New — §6.4 |

### 7.4 `main.py`

- Extend `ClusterRunRequest` with optional `geography: GeographyScope | None`
- `GeographyScope`: `state`, `counties[]`, `precincts[]` (Pydantic models mirroring segment DSL)
- Add `@app.get("/v1/public/arm/meta")`
- Persist `geography` + `hitRatingMode` on `rinx_targeting_jobs` JSON payload (staff review sees scope)

### 7.5 Staff ops / HITL

No workflow change. ARM Review displays geography summary on job detail card:

```
Scope: NC-03 · GREENE, SAMPSON · 12 precincts
Floor: adaptive (0.16) · Mode: relative
```

---

## 8. PR breakdown (implementation order)

| PR | Title | Files (primary) | Est. |
|----|-------|-----------------|------|
| **21a-1** | Precinct rollup loader + geography filter on cluster run | `precinct_features.py`, `arm_geo.py`, `aurora_features.py`, `cluster.py`, `main.py` | **Done** |
| **21a-2** | Adaptive floor + relative hit overlay | `cluster.py`, `targeting-engine.js`, tests | **Done** |
| **21a-3** | County-first segment payload + job JSON persistence | `cluster.py`, `staff_ops.py` | **Done** |
| **21a-4** | `GET /v1/public/arm/meta` | `arm_meta.py`, `main.py` | **Done** |
| **21a-5** | www geography panel + payload wiring | `index.html`, `targeting-engine.js`, `app.css` | **Done** |
| **21a-6** | Explain panel + ops export + methodology | `targeting-engine.js`, `methodology.html` | **Done** |

Deploy after 21a-1–4 (API); www 21a-5–6 can ship same release behind feature flag `RINX_ARM_GEO=1` in build if desired.

---

## 9. Acceptance criteria

| # | Test |
|---|------|
| A1 | Donor with strike list only: ARM behaves as today except adaptive floor improves NC-03 segment count (≥3 segments or ≥15% voters in range) |
| A2 | Donor scopes NC-03 to GREENE only: all segment counties ⊆ {GREENE}; voter counts drop vs full CD |
| A3 | Precinct paste `GREENE|ARBA` (valid pair): segments only include that precinct’s voters |
| A4 | Invalid county for CD → 400 with clear message |
| A5 | `GET /v1/public/arm/meta` returns countiesByCd without staff key |
| A6 | Studio geography block serializes identically to ARM `geography` (round-trip test) |
| A7 | Committed public map overlay still works; staff bulk commit unchanged |
| A8 | `python -m unittest test_pr21a_arm_geo.py` — floor math, geo filter, relative mode |
| A9 | Methodology § targeting-engine documents precinct grain + adaptive floor in donor vocabulary |

---

## 10. Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Precinct SQL slower than VTD | Restrict geography filters; same Aurora timeout patterns as segment preview |
| Donor confusion (too many controls) | Collapsed optional panel; default = CD-only |
| Relative vs absolute hit inconsistency | Expose `hitRatingMode` in explain; methodology footnote |
| Map overlay still CD-level | Accept v1; precinct choropleth is future PR |
| Job payload size growth | Cap `topPrecincts` at 5; full list in staff JSON only |

---

## 11. Principal decisions (binding — 2026-06-12)

| # | Question | Decision |
|---|----------|----------|
| Q1 | Show adaptive floor value to donors in explain? | **No** — donor copy: “Optimized for district density”; floor value staff-only (API/job JSON) |
| Q2 | Allow geography narrower than strike CDs (e.g. only 1 of 2 CDs)? | **No** — geography must span **all** strike-list CDs; prune invalid counties/precincts when strike list changes |
| Q3 | Cache public meta in www bundle vs live fetch? | **Yes — live fetch** on init, with **static bundle fallback** if API unavailable |
| Q4 | Re-run ARM auto-clear previous geography when strike list changes? | Prune invalid selections; keep valid subset (eng default until overridden) |

---

## 12. References

- [PR-20c-21-targeting-geo-design.md](./PR-20c-21-targeting-geo-design.md) — bands, adaptive floor math, COI deferred
- [PR-20-segment-studio.md](./PR-20-segment-studio.md) — Studio geography step
- [targeting-engine-plan.md](./targeting-engine-plan.md) — donor UX non-collision rules
- [PR-16-studio-hitl.md](./PR-16-studio-hitl.md) — commit gate (unchanged)
- `services/targeting-api/segment_engine.py` — `_normalize_precincts`, `build_meta`
- `services/staff-studio/src/components/StepGeography.tsx` — reference UX

---

*Shipped 2026-06-13. Status: `infra/LATEST-STATUS.json` v1.17.0 · PR-21b shipped · next eng: PR-22c. Mirror via `publish-ops-docs.ps1`.*