# PR-20c / PR-21 — Targeting Geo, Bands & COI Design

| Field | Value |
|-------|-------|
| **Status** | PR-20c **shipped** (2026-06-12) — engagement bands live in Studio + engine |
| **Depends on** | PR-20a (shipped), PR-12 (`aurora_features` / `nc_history_config`) |
| **Unlocks** | PR-21a ARM geo + adaptive floor, PR-21b COI presets |
| **NC live** | Only `NC` in state registry until additional state ingest |
| **Target elections** | 2028 primaries (2026 NC history = latest available training data) |

---

## 1. Design thesis

**Compute fine, present coarse, filter at the right grain.**

| Layer | Grain | Audience |
|-------|-------|----------|
| Feature SQL | Voter → **precinct** `(county_desc, precinct_abbrv)` | Engine |
| ARM clustering | Precinct aggregates (re-aggregated from voters) | Donor + staff |
| UI labels | **County + precinct** (`precinct_desc` primary, `precinct_abbrv` tooltip) | Donor + staff |
| VTD | Internal join / redistricting bridge only | Not default UI |
| Walk lists | Voter rows; expand multi-precinct VTDs on **pull** | Staff / field |

Canonical internal geo keys:

- **Precinct:** `(state, county_desc, precinct_abbrv)`
- **VTD (internal):** `(state, county_desc, vtd_abbrv)` — fixes cross-county collisions (e.g. `ROSE` in DUPLIN vs SAMPSON)

---

## 2. Delivery phases (updated)

| Phase | Scope |
|-------|-------|
| **PR-20b** | Segment Studio v0 — geography, party, elections, auth (`ops.rinx.win`) |
| **PR-20c** | Precinct feature SQL, voter-level bands, composite predicates, county/precinct filters, `brief` export, `featureSet` versioning |
| **PR-21a** | ARM: county/precinct scope, adaptive propensity floor, county-first segment payload, precinct-grain display counts, CD-relative warm/hot overlay — **spec:** [PR-21a-arm-geo-scope.md](./PR-21a-arm-geo-scope.md) |
| **PR-21b** | COI presets — Tier A (staff curated) + Tier B v1 (Package A suggestions) |
| **PR-21c** | State registry stubs for 49 states; live flag per ingest |
| **Future** | External election results overlay; COI Package B/C; donor COI shortcuts |

---

## 3. State registry

Filter DSL and `/meta` use a state registry. Only states with `live: true` appear in Studio and donor geo pickers.

```json
{
  "states": {
    "NC": {
      "live": true,
      "geo": {
        "county": "county_desc",
        "precinct": "precinct_abbrv",
        "precinctLabel": "precinct_desc",
        "vtd": "vtd_abbrv",
        "cd": "cong_dist_abbrv"
      },
      "elections": {
        "modeledPrimaries": ["06/07/2016 CONGRESSIONAL PRIMARY", "..."],
        "trumpGenerals": ["11/08/2016 GENERAL", "11/03/2020 GENERAL", "11/05/2024 GENERAL"],
        "latestPrimary": "03/03/2026 PRIMARY"
      },
      "minUnitVoters": 30
    }
  }
}
```

**Rules:**

- `latestPrimary` drives Studio default election toggle (2026 GOP primary **ON** for NC).
- When 2028 NC primary lands in ingest, bump `latestPrimary` only — no DSL break.
- Non-live states: registry entry exists; API returns `503` or omits from meta if queried.

**Min unit voters:** `30` per precinct aggregate (same as VTD today). Revisit only if a state shows many sub-30 precincts (e.g. MT, AK) — configurable per state in registry.

---

## 4. Feature SQL — precinct re-aggregation

Replace VTD rollup in `aurora_features.py` with precinct rollup:

1. Reuse PR-12 `voter_scored` CTE (per-voter propensity, loyalty, Trump generals, cross-ballot).
2. `GROUP BY state, cd_num, county_desc, precinct_abbrv` with `HAVING COUNT(*) >= minUnitVoters`.
3. Keep `(county_desc, vtd_abbrv)` in voter-level CTE for VTD→precinct expansion on pull.
4. Emit `featureSet` + `bandSchemaVersion` on every ARM job and segment export.

**Future-proof bands:** Absolute thresholds are primary. High-Trump CDs in WV, AL, TX, FL, SC, WY, OK will surface HOT segments under absolute rules once data is ingested. NC-03 low aggregate propensity is not a permanent constraint — algorithm improvements may also shift NC distributions.

---

## 5. Band model

### 5.1 Absolute (primary)

| Band | Voter-level rule | Precinct aggregate (ARM) |
|------|------------------|---------------------------|
| Primary fighter | `primary_propensity_raw >= 4/6` | Mean / rep-weighted share |
| High loyalty | `gop_loyalty_composite >= 0.7` | Rep-weighted aggregate |
| Trump general | `trump_general_loyalty` per REP rules | Rep-weighted aggregate |

### 5.2 Composite predicates (DSL first-class)

Examples:

```json
"features": {
  "all": [
    { "field": "trump2024BallotRepShare", "op": "gte", "value": 0.8 },
    { "field": "gopLoyaltyComposite", "op": "gte", "value": 0.7 },
    { "field": "primaryPropensityRaw", "op": "gte", "value": 0.67 }
  ]
}
```

`trump2024BallotRepShare` and similar metrics are **voter-file computed first** (REP ballots in Trump generals / participating voters in unit). See §9 for external results overlay (deferred).

### 5.3 Relative overlay (ARM only, fallback)

When absolute HOT precinct count in a CD `< threshold` (e.g. 2):

- Compute CD-relative quartiles on precinct fighter share / loyalty.
- Label segments HOT/WARM/COLD relative to CD.
- Segment Engine keeps **absolute voter-level** filters only.

### 5.4 Adaptive propensity floor (ARM)

Per CD, before KMeans:

```
floor = min(
  global_cap,           // upper bound e.g. 0.35 — not a minimum
  max(
    district_p25,       // NC-03 precinct p25 ≈ 0.156
    floor_for_coverage  // retain >= k precincts OR >= 15% CD voters
  )
)
```

If fewer than `k` precincts survive, lower floor until `k` qualify or district p10 is reached. Prevents NC-03 collapse (1 segment · 1,559 voters at fixed 0.35).

---

## 6. Filter DSL (PR-20c sketch)

```json
{
  "version": 2,
  "state": "NC",
  "featureSet": "pr-12-nc-history",
  "bandSchemaVersion": 1,
  "geography": {
    "congressionalDistricts": ["03"],
    "counties": ["GREENE", "SAMPSON"],
    "precincts": [
      { "county": "DUPLIN", "precinct": "ALBE" }
    ],
    "geoPresetId": null
  },
  "registration": {
    "status": ["A"],
    "party": ["REP", "UNA"]
  },
  "elections": {
    "all": [
      {
        "electionDesc": "03/03/2026 PRIMARY",
        "voted": true,
        "votedParty": ["REP"]
      }
    ]
  },
  "features": {
    "all": [
      { "field": "primaryPropensityRaw", "op": "gte", "value": 0.667 }
    ],
    "any": [],
    "none": []
  },
  "output": {
    "columnSet": "walk_list",
    "maxRows": 5000,
    "orderBy": ["county_desc", "precinct_abbrv", "last_name"]
  }
}
```

**Defaults (Studio):**

- `latestPrimary` voted REP: **ON**
- Active + REP/UNA: common preset for primary fights
- Geography: at least one constraint (CD, county, precinct, or staff geo preset)

**VTD expansion on pull:** When ARM segment includes VTDs spanning multiple precincts, pull expands to all constituent `(county, precinct)` pairs. Display counts remain at **precinct grain**.

---

## 7. ARM API changes (PR-21a)

### Request

```json
{
  "strikeList": [29],
  "preset": "balanced",
  "districts": ["NC-03"],
  "geography": {
    "counties": ["GREENE"],
    "precincts": [{ "county": "DUPLIN", "precinct": "ALBE" }]
  },
  "linkedByDistrict": { "NC-03": [{ "name": "Gregory Murphy", "upset": 0.72 }] },
  "options": {
    "kPerDistrict": 4,
    "minPrimaryPropensity": null
  }
}
```

`minPrimaryPropensity: null` → adaptive floor (§5.4). Explicit value overrides for analyst tuning.

### Response segment shape (county-first)

```json
{
  "id": "nc_03_alpha",
  "label": "PRIMARY FIGHTERS",
  "cdId": "NC-03",
  "hitRating": "WARM",
  "hitRatingMode": "relative",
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
  "featureMeta": { "gopLoyaltyTier": "MED", "propensityTier": "LOW" },
  "featureMetaStaff": { "..." : "..." }
}
```

Donor copy uses county + `precinct_desc` — never raw VTD codes on the main path.

---

## 8. Communities of interest (COI)

### Tier A — Staff curated (source of truth)

- Table: `staff_ops.geo_presets` (id, name, state, counties[], notes, curated_by, promoted_at)
- Staff-only v1 — **not** exposed on donor ARM
- Overrides any Tier B suggestion with the same id or overlapping promotion

### Tier B — Algorithmic suggestions v1 (Package A — ship)

**Signals (data we already have):**

1. **County adjacency** — static neighbor graph from Census TIGER (NC ~100 counties).
2. **Co-primary correlation** — county pairs correlated on precinct primary-participation vectors (6 modeled primaries).
3. **Co-Trump-general correlation** — same on Trump general participation (2016/2020/2024).

**Suggestion algorithm:**

```
connected components where
  adjacent(county_a, county_b)
  AND (primary_corr(a,b) > 0.7 OR trump_corr(a,b) > 0.7)
```

Staff UI: *"Suggested: GREENE + LENOIR (co-primary 0.82)"* → **Promote to Tier A** or dismiss.

**Governance:**

- Tier B never auto-applies to donor ARM or Segment pulls.
- Track accept/reject rate; if accept rate `< 30%` over N suggestions → deprecate Tier B.
- After deprecation: COI is **null** unless Tier A preset exists.

### Package B — Future consideration (document only)

**Public geography overlays** — not v1.

| Signal | Source | Use |
|--------|--------|-----|
| Media market (DMA) | Public DMA↔county crosswalk | Non-adjacent markets (e.g. shared TV) |
| Rural-urban continuum | USDA RUCC codes | Density-aware blobs |
| Commuting zones | Census LEHD | Shared labor markets |

**Tradeoffs:** Extra ingest and maintenance; DMA ≠ primary politics; useful for draft COIs staff must still promote to Tier A.

### Package C — Future consideration (document only)

**Anchor institutions** — not v1.

| Signal | Source | Use |
|--------|--------|-----|
| Military bases | Public geodata | Tag counties (e.g. Onslow) |
| Universities / prisons | Public datasets | Sparse anchors |

**Tradeoffs:** Politically sensitive labels; low coverage; best as annotation on Tier A presets, not standalone clustering.

---

## 9. External election results overlay (deferred sub-feature)

**v1:** All Trump %, margin, and composite bands use **voter-file computed** metrics from `voter_history` (ballot `voted_party_cd`, election participation).

**Future overlay:**

| Layer | Purpose |
|-------|---------|
| Ingest precinct/county official results (CSV/API) | Validate and enrich display |
| `externalTrump2024Pct` on geo units | Compare file-computed vs certified |
| Staff badge | "Certified 84% Trump (2024)" on precinct cards |

**Rules:**

- Filters and ARM scoring remain voter-file based until overlay is validated per state.
- Overlay is display + optional staff filter — never silently replace file-computed bands in v1.
- Document per-state results source and refresh cadence when implemented.

---

## 10. Versioning

| Field | When bumped |
|-------|-------------|
| `featureSet` | PR-12 algorithm change (e.g. `pr-12-nc-history` → `pr-12b-nc-history`) |
| `bandSchemaVersion` | DSL predicate catalog change |
| Saved segment definitions | Pin `featureSet` + `bandSchemaVersion`; warn on replay if mismatch |

---

## 11. NC verification notes (2026-06-12)

| Finding | Implication |
|---------|-------------|
| `precinct_abbrv` ≈ election precinct (~2.5k voters avg), not county commissioner (3–5 per county) | UI label **Precinct**; use `precinct_desc` |
| 84% county+VTD map 1:1 to single precinct | Precinct targeting is the right public grain |
| VTD `ROSE` collides across DUPLIN / SAMPSON | Require `county_desc` in internal VTD key |
| NC-03 zero precincts with avg raw propensity ≥ 0.35 | Adaptive ARM floor required |
| 29,075 REP+UNA voters ≥4/6 primaries; 20,303 also voted 2026 GOP primary | Voter-level absolute bands work; 2026 default ON is viable |

---

## 12. Implementation checklist

- [ ] `precinct_features.py` — precinct rollup SQL for ARM (PR-21a)
- [x] `voter_features_sql.py` — shared voter_scored CTE for Segment Engine
- [x] `state_registry.py` — NC live state config
- [x] `segment_engine.py` — v2 DSL, features block, precinct geo, `brief` export
- [ ] `cluster.py` — precinct load, adaptive floor, relative hit overlay, county-first response
- [ ] `main.py` — ARM `geography` on `ClusterRunRequest`
- [ ] `staff_ops` — `geo_presets` + Tier B suggestion job (Package A)
- [ ] `/meta` — state registry, precinct list filtered by county, `latestPrimary`
- [ ] Studio UI — bands, composite predicates, 2026 primary default ON
- [ ] Docs — methodology page update for precinct grain + adaptive floor

---

## 13. References

- `services/targeting-api/aurora_features.py` — PR-12 voter_scored CTE
- `services/targeting-api/nc_history_config.py` — modeled elections
- `docs/PR-20-segment-studio.md` — Studio flows
- `docs/targeting-engine-plan.md` — donor UX contract