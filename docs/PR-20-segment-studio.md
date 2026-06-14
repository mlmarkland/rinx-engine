# PR-20 — Segment Engine + Segment Studio

| Field | Value |
|-------|-------|
| **Status** | **Shipped (2026-06-12)** — PR-20a/b/c + production hardening live |
| **Depends on** | PR-15 (NC ingest live), PR-14 (`staff_ops` schema), PR-12 (feature SQL patterns) |
| **Unlocks** | PR-16 (HITL), PR-17 (donor overlay), PR-18 (email/SMS), PR-19 (agent suggestions) |
| **Last updated** | 2026-06-12 |
| **Studio host** | `https://ops.rinx.win` (Hybrid: Cloudflare static + Access) |
| **Engine host** | `https://api.rinx.win/v1/staff/segments/*` (ECS targeting-api) |
| **nocoDB host** | `https://staff.rinx.win` (workflow only — not Studio) |

---

## 1. Problem

RINX has **four personas**, not two:

| Persona | Needs | Current gap |
|---------|-------|-------------|
| Donor | ARM strike, map | Covered (`api.rinx.win`) |
| Field / comms staff | Approve sends, see status | PR-14 nocoDB (workflow) — OK direction |
| **Political professional** | Checkbox criteria → **small rich voter pulls** in GUI | **Missing** |
| Power user | SQL, arbitrary pulls, feature tuning | Raw Aurora + future API |

**80–96% of segments** will be composed by staff/pros, not donor ARM. nocoDB cannot be the segment builder — it assumes tables already exist and breaks on millions of rows.

PR-20 adds **Segment Studio** (GUI for political professionals) on top of a shared **Segment Engine** (API + SQL) that power users also call directly.

---

## 2. Three staff surfaces (one backend)

```
┌─────────────────────────────────────────────────────────────┐
│ A. Workflow cockpit — staff.rinx.win/nocodb (PR-14, slimmed) │
│    HITL queue · ingest status · send logs · donor aggregates │
│    Persona: field / comms staff                              │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│ B. Segment Studio — ops.rinx.win (PR-20b) NEW                │
│    Criteria GUI → preview count → pull rich slice (capped)   │
│    Persona: political professionals                          │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│ C. Analyst bench — SQL client + Segment API + CLI (PR-20a)   │
│    Persona: power users                                      │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
              Segment Engine (targeting-api `/v1/staff/segments/*`)
                              │
                              ▼
              Aurora: voter_registration · voter_history · staff_ops
```

**nocoDB scope after PR-20:** workflow tables only — never `voter_registration` / `voter_history` grids.

---

## 3. Delivery phases

| Phase | Scope | Exit |
|-------|-------|------|
| **PR-20a** | Filter DSL, preview/pull API, S3 CSV, `rinx_segment_exports` | **Done** — `api.rinx.win` |
| **PR-20b** | Segment Studio v0 (NC geography + party + elections) | **Done** — `ops.rinx.win` |
| **PR-20c** | Engagement bands (primary fighter, propensity, GOP loyalty) | **Done** — see [PR-20c-21-targeting-geo-design.md](./PR-20c-21-targeting-geo-design.md) |
| **Hardening** | Async preview, filter adjudication, reset/delete UX | **Done** — June 12 session |
| **PR-21a** | ARM county/precinct scope, adaptive floor, county-first segments, precinct display | Donor ARM matches staff geo vocabulary |
| **PR-21b** | COI presets (Tier A staff + Tier B Package A suggestions) | Saved geo blobs for pros |
| **PR-20d** | Donor overlay filters (PR-17), map pick, multi-state live ingest | Loop closure |

---

## 4. Row caps & roles

| Surface | Default max | Rich columns | Override |
|---------|-------------|--------------|----------|
| Segment Studio | 5,000 | Walk-list set (§7) | Role `staff_lead` → 10,000 |
| Segment API (CLI) | 50,000 | Full export column set | `analyst` → unlimited + audit |
| nocoDB | 0 voter rows | — | — |

Preview always returns **count** with `adjudicationNotes` when overlapping criteria are collapsed. Studio preview is **count-only** (no county breakdown) for reliability. Async preview + polling bypasses Cloudflare's ~30s proxy limit on `ops.rinx.win`.

---

## 5. Filter DSL (Segment Engine contract)

Single JSON spec used by Studio, API, and saved definitions.

```json
{
  "version": 1,
  "state": "NC",
  "geography": {
    "congressionalDistricts": ["03", "11"],
    "counties": ["MECKLENBURG"],
    "vtds": ["037.001", "037.002"],
    "precincts": []
  },
  "registration": {
    "status": ["A"],
    "party": ["REP", "UNA"],
    "gender": null,
    "ageMin": null,
    "ageMax": null
  },
  "elections": {
    "all": [
      {
        "electionDesc": "03/03/2026 PRIMARY",
        "voted": true,
        "votedParty": ["REP"]
      }
    ],
    "any": [],
    "none": []
  },
  "features": {
    "primaryPropensityBand": null,
    "gopLoyaltyBand": null,
    "hitRating": null
  },
  "donor": {
    "donatedToRinx": null
  },
  "output": {
    "columnSet": "walk_list",
    "maxRows": 5000,
    "orderBy": ["county_desc", "vtd_abbrv", "last_name"]
  }
}
```

### Semantics

| Block | Logic |
|-------|-------|
| `geography.*` | AND within block; empty array = no filter on that dimension |
| `registration.*` | AND |
| `elections.all` | Voter must satisfy **every** rule (EXISTS in `voter_history`) |
| `elections.any` | Voter satisfies **at least one** |
| `elections.none` | Voter satisfies **none** |
| `features.*` | PR-20c — computed server-side from PR-12 scoring CTEs; bands: `low` / `medium` / `high` |
| `donor.*` | PR-20d — join `donor_contributions` / `rinx_voter_identity` |

**Validation rules (API):**

- At least one geographic constraint **or** explicit `analystOverride: true` (power user only)
- `maxRows` clipped to caller’s role cap
- Unknown `electionDesc` → 400 with list of valid NC elections from `rinx_elections` / distinct history

---

## 6. Aurora schema (`staff_ops`)

```sql
-- Saved criteria (political pro "my segments")
CREATE TABLE staff_ops.rinx_segment_definitions (
  definition_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  description     TEXT,
  state_code      CHAR(2) NOT NULL DEFAULT 'NC',
  filter_json     JSONB NOT NULL,
  created_by      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at     TIMESTAMPTZ
);

-- Each preview/pull run
CREATE TABLE staff_ops.rinx_segment_exports (
  export_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  definition_id   UUID REFERENCES staff_ops.rinx_segment_definitions(definition_id),
  filter_json     JSONB NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'ready', 'failed', 'expired')),
  preview_count   BIGINT,
  row_count       BIGINT,
  max_rows        INTEGER NOT NULL,
  column_set      TEXT NOT NULL DEFAULT 'walk_list',
  s3_bucket       TEXT,
  s3_key          TEXT,
  error_message   TEXT,
  requested_by    TEXT NOT NULL,
  ingest_run_id   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ
);

CREATE INDEX idx_segment_exports_status ON staff_ops.rinx_segment_exports (status, created_at DESC);
CREATE INDEX idx_segment_exports_requester ON staff_ops.rinx_segment_exports (requested_by, created_at DESC);
```

**Materialization:** async job writes CSV to `s3://rinx-s3-nc-vote-data-bucket-1/staff-exports/{export_id}.csv` (prefix IAM-scoped). Studio grid reads via paginated API from a temp result snapshot or streams from S3 Parquet (v2).

**Grants:**

- `nocodb_readonly` — SELECT on exports/definitions + summary views only
- `staff_segment_runner` (new SM secret) — used by ECS targeting-api for SELECT on voter tables + INSERT on exports
- Power analysts — existing admin or read-only Aurora login outside nocoDB

---

## 7. Output column sets

### `walk_list` (Studio default)

| Label in UI | Column |
|-------------|--------|
| Voter ID | `ncid` |
| Last name | `last_name` |
| First name | `first_name` |
| Street | `res_street_address` |
| City | `res_city_desc` |
| ZIP | `zip_code` |
| County | `county_desc` |
| Precinct / VTD | `vtd_abbrv` |
| CD | `cong_dist_abbrv` |
| Party | `party_cd` |
| Status | `voter_status_desc` |
| Phone | `full_phone_number` (if present) |
| Reg date | `registr_dt` |

### `brief` (aggregate export)

`county_desc`, `vtd_abbrv`, `party_cd`, `voter_count` — for summary tables.

### `analyst` (power user)

All registration columns + optional history flags as extra columns per requested elections.

---

## 8. API (`targeting-api`)

All routes require `X-RINX-STAFF-KEY` (and later staff JWT). Rate-limited per key.

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/v1/staff/segments/meta` | NC counties, CDs, elections, band presets, caps |
| `POST` | `/v1/staff/segments/preview` | Sync preview `{ count, warnings[], adjudicationNotes[] }` |
| `POST` | `/v1/staff/segments/preview/async` | Start background preview → `{ previewId }` |
| `GET` | `/v1/staff/segments/preview/status/{previewId}` | Poll async preview result |
| `POST` | `/v1/staff/segments/pull` | `{ filter, label? }` → `{ exportId, status }` |
| `GET` | `/v1/staff/segments/{exportId}` | Export status |
| `GET` | `/v1/staff/segments/{exportId}/rows` | Paginated rows for Studio grid (`limit` ≤ 200) |
| `DELETE` | `/v1/staff/segments/exports/{exportId}` | Delete S3 CSV + export row (voter tables untouched) |
| `GET/POST/PUT/DELETE` | `/v1/staff/segments/definitions` | Saved definitions in `rinx_segment_definitions` (PR-20d) |
| `GET` | `/v1/staff/segments/exports/recent` | Recent walk-list pulls from Aurora |

**Implementation notes:**

- Reuse `aurora_features.py` CTE patterns for PR-20c feature bands
- Preview uses `SELECT COUNT(DISTINCT vr.ncid)` with same WHERE/JOIN builder
- Pull uses `COPY (SELECT …) TO PROGRAM` or batched RDS Data API → S3 (prefer UNLOAD or awswrangler-style batch for large analyst pulls)
- Log every preview/pull to `rinx_segment_exports` + CloudTrail

---

## 9. Segment Studio UI flows (v0 wireframes)

Host: **`https://ops.rinx.win`** — Hybrid hosting (locked 2026-06-12):

- **UI:** Cloudflare static/Pages + **Cloudflare Access** (staff email/IP gate)
- **API:** `api.rinx.win` segment routes on ECS (Aurora + S3 exports)
- **Auth:** No `RINX_STAFF_API_KEY` in the Studio bundle; staff session or Access JWT validated on `api` (PR-20b)
- **`staff.rinx.win`** remains nocoDB workflow cockpit only

### 9.1 Home

- **My saved segments** (cards: name, last run count, “Run again”)
- **New segment** (primary CTA)
- **Recent exports** (status chips: preview / ready / failed)
- Link: **Workflow queue** → nocoDB (HITL jobs)

### 9.2 New segment — Step 1: Geography *(shipped)*

- State: NC (locked v0)
- Congressional district: multi-select (01–14) — **pick CD first** to filter counties
- County: multi-select filtered by selected CDs (`countiesByCd` from `/meta`)
- Precinct paste (`COUNTY|PRECINCT`) · VTD (advanced, staff-only)
- **Reset selections** (centered toolbar)
- **Live preview badge** via async preview + polling

### 9.3 Step 2: Voter criteria & engagement *(shipped)*

- Registration: Active / include inactive · Party chips
- **Engagement bands:** Primary fighter, High/Medium propensity, GOP loyalty presets
- **Adjudication:** Overlapping propensity rules collapse to strictest; shown in “Effective criteria”
- Elections: Even-year primaries + generals (no municipals); **AND** semantics
- **Reset selections**

### 9.4 Step 3: Review & pull *(shipped)*

- Summary + preview count + adjudication notes
- Block pull if count > 5,000 Studio cap
- Optional label · **Pull segment** → results grid
- **Reset selections** (clears pull label)

### 9.5 Results grid *(shipped)*

- Sort / filter · Download CSV · **Save segment** (localStorage + links `exportId`)
- **Send for review** — *PR-17 / plane B (campaign router)* — routes walk-list to comms/field queue; **not** public map commit
- **Export to campaign** — *PR-18 (not wired)*

### 9.8 ARM Review queue *(PR-16 — Studio, not nocoDB)*

Donor **ARM STRIKE** runs land in `staff_ops.rinx_targeting_jobs`. Studio adds **ARM Review**: approve → commit to **public Battle Map**. See [PR-16-studio-hitl.md](./PR-16-studio-hitl.md).

**nocoDB / future platform** = plane B only: junior/volunteer staff route approved segments to execution (SMS, social, door knock). Never ARM review or map commit.

### 9.6 Home *(shipped)*

- **My saved segments** — Run again · **Delete** (purges linked S3 exports)
- **Recent exports** — View · **Delete**

### 9.7 Remaining / non-goals

- No map draw (PR-21a)
- No donor overlay filters (PR-20d)
- ~~No server-side saved definitions~~ **PR-20d shipped** — Aurora `rinx_segment_definitions`; Studio migrates legacy localStorage once
- No edit-in-grid write-back to Aurora

---

## 10. v0 criteria catalog (NC data available today)

From `voter_registration` (~9.1M) + `voter_history` (~36M) after PR-15 ingest.

### Geography (ready)

| Criterion | Source column | Studio control |
|-----------|---------------|----------------|
| Congressional district | `cong_dist_abbrv` | Multi-select 01–14 |
| County | `county_desc` | Multi-select |
| VTD / precinct | `vtd_abbrv`, `precinct_abbrv` | Multi-select / paste |
| Municipality | `municipality_desc` | v0.1 optional |

### Registration (ready)

| Criterion | Source | Notes |
|-----------|--------|-------|
| Active voter | `status_cd = 'A'` | Default on |
| Party | `party_cd` | REP / DEM / UNA / LIB / etc. |
| Gender | `gender_code` | Optional |
| Age band | `age_at_year_end` | Min/max sliders |
| Reg date range | `registr_dt` | Optional |

### Elections (ready)

Election descriptors from NC history file (examples; `/meta` returns live distinct list):

| Friendly label | `election_desc` |
|----------------|-----------------|
| 2026 Primary | `03/03/2026 PRIMARY` |
| 2024 General | `11/05/2024 GENERAL` |
| 2024 Primary | `03/05/2024 PRIMARY` |
| 2022 General | `11/08/2022 GENERAL` |
| 2020 Primary | `03/03/2020 PRIMARY` |
| 2016 General | `11/08/2016 GENERAL` |

Per rule: voted yes/no, `voted_party_cd` = REP/DEM/UNA where applicable.

### Features (PR-20c — not v0 UI)

Full spec: [PR-20c-21-targeting-geo-design.md](./PR-20c-21-targeting-geo-design.md).

| Band | Rule of thumb |
|------|----------------|
| Primary fighter (voter-level) | ≥ 4/6 modeled GOP primaries |
| High GOP loyalty | `gop_loyalty_composite` ≥ 0.7 |
| Composite | e.g. Trump 2024 REP share ≥ 0.8 + loyalty + propensity |
| HOT / WARM / COLD (ARM) | Absolute precinct tiers; CD-relative overlay when sparse |
| Default election | Latest primary (NC: 2026 GOP) voted REP — **ON** |

### Donor (PR-20d)

Requires PR-17 tables — placeholder in DSL.

---

## 11. nocoDB repurpose (PR-14 slim)

| Keep in nocoDB | Remove from nocoDB |
|----------------|-------------------|
| `rinx_targeting_jobs` HITL queue (read-mostly) | `voter_registration` / `voter_history` |
| `v_ingest_latest`, `v_nc_registration_by_cd` | Free-text edit of `status` column |
| `rinx_segment_exports` status board (read-only, synced) | Expecting spreadsheet browse of millions |
| Donor event aggregates (PR-17) | |

Optional: nocoDB **webhook** on “Approve export” row → `POST /v1/staff/campaigns/trigger`.

---

## 12. Auth & audit

| Item | Approach |
|------|----------|
| Studio + API auth | `X-RINX-STAFF-KEY` v0; later SSO (Cloudflare Access or Cognito) |
| Per-user attribution | `requested_by` / `created_by` from staff identity |
| Audit | `rinx_segment_exports` + CloudWatch; no PII in logs |
| IP restrict | Same staff ALB allowlist |
| FEC / compliance | Export actions tied to staff user; retention `expires_at` on S3 objects (90d default) |

---

## 13. PR plan (implementation DAG)

```
PR-20a (engine) ──► PR-20b (studio v0) ──► PR-20c (feature bands)
        │                    │
        └────────────────────┴──► PR-16 (HITL commit from export)
                                 PR-18 (campaign send from export)
                                 PR-17 (donor overlay → PR-20d)
```

### PR-20a tasks (engine only)

1. Migration `008_segment_exports.sql` — tables + grants
2. `segment_engine.py` — filter → SQL builder (NC v0)
3. API routes on `targeting-api`
4. `scripts/pull-segment.ps1` — CLI for power users
5. S3 export + signed download URL
6. Tests: preview count on known VTD; cap enforcement

### PR-20b tasks (studio)

1. `staff-studio/` — Vite + React, served from staff ALB path or subdomain
2. Meta endpoint drives dropdowns
3. Three-step wizard + results grid
4. Deploy script alongside nocoDB ECS

---

## 14. Success criteria

| Persona | Test |
|---------|------|
| Political pro | Check CD-03 + county + “2026 PRIMARY voted REP” → preview → pull → see ≤5k rows with names/addresses in Studio |
| Power user | Same filter via `pull-segment.ps1` → CSV on disk in <60s for <50k rows |
| Comms staff | See export row in nocoDB status board; no voter grid in nocoDB |
| Donor loop | Donor ARM job still lands in `rinx_targeting_jobs`; pro can compose unrelated segment in Studio |

---

## 15. Open decisions

1. **Studio hosting:** separate ECS static container vs path on nocoDB ALB (`/studio`)
2. **Grid data path:** paginate from Aurora temp table vs S3 Parquet for pulled sets
3. **Staff identity:** email from Cloudflare Access vs shared API key per user
4. **Multi-state:** filter DSL is state-keyed; NC-only v0

---

## 16. References

- [FUTURE-ARCHITECTURE.md §4.2](../infra/FUTURE-ARCHITECTURE.md) — actionable ops plane
- [ROADMAP-2026-06-11.md](./ROADMAP-2026-06-11.md) — PR-14/16/17
- `services/targeting-api/aurora_features.py` — PR-12 feature SQL
- `services/targeting-api/nc_history_config.py` — modeled elections
- `scripts/validate-nc-registration.ps1` — NC column contract