# RINX PAC — Future Architecture & Event Plane

| Field | Value |
|-------|-------|
| **Last updated** | 2026-06-11 |
| **Document version** | 1.2.0 |
| **Status** | Specification — not yet implemented |
| **Companion** | [ARCHITECTURE-AND-OPS.md](./ARCHITECTURE-AND-OPS.md) (live stack) |

This document captures product direction and AWS design constraints so current infra (Aurora, S3, ECS API, Cloudflare static) can evolve without rework.

---

## 1. Design principles

1. **National voter graph, state-sourced truth** — Registration and history remain authoritative per state; RINX maintains a national identity layer that links donors, voters, staff actions, and agent outputs.
2. **Every action is an event** — Browser, donor, PAC staff, volunteer, backend worker, and future AI agents emit structured events that propagate across the system.
3. **Open loop, emergent learning** — No siloed subsystems. Downstream consumers (analytics, targeting refresh, agent swarm, HITL review) subscribe to the same event fabric and can feed improvements back.
4. **Violence continuity** — Machine plane survives actual violence on principal; dynamic elastic COG routes KYC gates to minimum sufficient humans (swarm primary, API + Merkle hardline). Spec: `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md`.
4. **Idempotent, auditable writes** — Donor ingest and identity merges must be replayable and traceable (FEC, PII, and operational audit requirements).
5. **Incremental delivery** — Build the event spine and identity schema early; wire Anedot and agents as consumers/producers later.

---

## 2. Anedot donor → national voter database

### 2.1 Goal

When a user donates on `rinx.win` through **Anedot**, their donation and identity should propagate into the **national database** for their state:

- **Match path:** Append donation metadata to an existing voter's registration/history record when identity can be resolved.
- **Create path:** Create a new donor/voter identity row when the person has not registered, donated before the latest state mirror, or cannot be matched with sufficient confidence.

### 2.2 Trigger & ingress

| Source | Mechanism | Notes |
|--------|-----------|-------|
| Anedot | Webhook `POST` → API Gateway or ALB route | Signed payload verification; idempotency key = Anedot transaction ID |
| Manual / batch | S3 drop or staff upload | Reconciliation and backfill |

**Endpoint (live stub):** `POST /v1/ingest/anedot/webhook` on targeting-api — `validation_stub` mode until PR-17 full ingest. Configure Anedot dashboard webhook to `https://api.rinx.win/v1/ingest/anedot/webhook`. Exploration: `docs/ANEDOT-ZAPIER-EXPLORATION.md` (Zapier interim use cases; prefer native webhook over Zapier for production).

### 2.3 Identity resolution pipeline

```
Anedot webhook
  → validate signature + dedupe (transaction_id)
  → normalize donor payload (name, address, email, phone, amount, employer, FEC fields, UTM)
  → resolve state from address / self-reported / IP geo (fallback)
  → identity match against voter_registration (state partition)
       ├─ high confidence → link donor_id ↔ voter_id (rinx_voter_identity)
       ├─ medium confidence → queue for HITL / fuzzy review
       └─ no match → create provisional identity (source=anedot, status=unlinked)
  → append donation row (donor_contributions)
  → append voter_history extension OR donor-only history stub
  → emit events: DonationReceived, IdentityLinked | IdentityCreated | IdentityMatchQueued
```

### 2.4 Match keys (ordered, configurable per state)

1. State voter ID (if Anedot or prior RINX session captured it)
2. Normalized address + DOB (when available)
3. Email / phone (weak signals — never sole match for voter linkage)
4. Fuzzy name + ZIP + state

**Rule:** Donation always persists even if voter match fails. Unlinked donors remain first-class records for targeting and outreach.

### 2.5 Data model extensions (Aurora)

Planned tables (names tentative):

| Table | Purpose |
|-------|---------|
| `rinx_voter_identity` | Canonical RINX person key; links `voter_id`(s), `donor_id`, external IDs |
| `donor_contributions` | FEC-relevant contribution rows; Anedot transaction ID unique |
| `donor_identity_provisional` | Pre-registration donors; promoted when state file matches |
| `identity_match_queue` | Medium-confidence matches for staff/agent review |
| `ingest_run` | State mirror batch metadata (`s3_key`, `row_counts`, `completed_at`) |

**Existing tables (unchanged as source of truth):**

- `voter_registration` — state file mirror
- `voter_history` — state file mirror

Donation append semantics:

- **Linked voter:** Insert `donor_contributions` + optional `voter_history` annotation row or JSONB sidecar on identity (prefer separate table for audit).
- **Unlinked donor:** Insert `donor_identity_provisional` + `donor_contributions`; promotion job runs on each state ingest (PR-15).

### 2.6 Timing & state mirror lag

State registration files refresh on a schedule (S3 → Aurora, PR-15). A donor may donate **before** the latest mirror includes them.

| Scenario | Behavior |
|----------|----------|
| Donor matches current `voter_registration` | Link immediately |
| Donor not in DB yet, will appear in next mirror | Provisional record; `IdentityPromotion` job after ingest |
| Donor never registers | Permanent donor-only identity; still usable for segmentation and compliance |

### 2.7 AWS components (future)

| Component | Role |
|-----------|------|
| API Gateway or ALB path | Anedot webhook ingress |
| Lambda or ECS task | Webhook handler + identity resolver |
| SQS | Buffer webhooks; retry failed matches |
| EventBridge | `rinx.donations`, `rinx.identity` events |
| Step Functions | Optional orchestration for promotion + notify |
| Secrets Manager | `rinx-anedot-webhook` (JSON key `rinx-anedot-webhook`; env `RINX_ANEDOT_WEBHOOK_SECRET_ID`) |
| S3 | Raw webhook payload archive (compliance) |

### 2.8 Donor data security — Anedot (strict handling)

**Anedot donor data is not voter-file public record.** It must be handled more strictly than state rolls: FEC obligations, payment-adjacent fields, and breach risk.

#### 2.8.1 Sensitivity tiers

| Tier | Examples (depends on Anedot payload) | Storage | Who sees it |
|------|--------------------------------------|---------|-------------|
| **T0 — never persist** | Full PAN/CVV, raw card tokens if returned | Drop at ingest; log redaction event only | Nobody |
| **T1 — staff backend only** | Last-4, billing address, employer/occupation, email, phone, full donation amount, transaction IDs | Aurora `donor_*` tables + encrypted S3 archive; KMS at rest | PAC staff via PR-14 / authenticated staff APIs |
| **T2 — operational aggregate** | Donation count by district, segment boost flags, no identity | Targeting refresh, analytics | Internal jobs; never www |
| **T3 — public www** | None of the above by default | N/A | Donors see strike UX only; no donor DB rows |

**Ingest rule:** Webhook handler applies a **redaction map** before any write that could reach logs, EventBridge, or non-staff APIs. Fields to strip or tokenize at minimum: `card_number`, `cvv`, `pan`, `account_number`, and any Anedot payment token not needed for reconciliation. *Confirm exact field names when Anedot integration is wired.*

**Frontend vs backend:**

- **Frontend / www / public APIs** — never return T1 fields; donor-facing UI does not read `donor_contributions` directly.
- **Backend / staff plane** — full T1 retained for compliance, reconciliation, and ops (PAC staff already entitled). Access via IAM + staff auth, not the public `api.rinx.win` targeting routes.

#### 2.8.2 Breach hardening (primary future requirement)

Donor ingest path must be **hardened against external breach** — higher bar than voter-file ingest.

| Control | Implementation target |
|---------|----------------------|
| **Ingress isolation** | Dedicated webhook route (`/v1/ingest/anedot/webhook`) on separate Lambda or ECS service — not mixed with public targeting routes |
| **Authentication** | Anedot HMAC/signature verification; reject unsigned; idempotency on `transaction_id` |
| **Network** | WAF on ingress (rate limit, geo, IP allowlist if Anedot publishes ranges); no donor tables in publicly reachable read paths |
| **Encryption** | KMS CMK for S3 raw payload bucket, Aurora columns with payment-adjacent data, Secrets Manager for webhook secret |
| **Least privilege IAM** | Ingest role: write-only to `donor_*` + archive prefix; targeting-api task role: **no** donor table read |
| **Audit** | CloudTrail on all donor-data API calls; `donor_access_log` for staff reads; immutable S3 archive with Object Lock (optional) |
| **Event plane** | EventBridge events carry `donor_id` hash / transaction ID only — never email, card, or full payload |
| **Monitoring** | GuardDuty + alerts on anomalous S3/RDS access; failed webhook signature spike alarms |
| **Segmentation** | Consider separate security group / subnet for ingest workers; no SSH; no public egress except required AWS APIs |

#### 2.8.3 Ingest pipeline (secure)

```
Anedot POST (TLS)
  → WAF → API Gateway / dedicated ALB listener
  → verify signature
  → redact T0 fields (CC#, CVV, full PAN)
  → write full T1 payload to s3://.../donor-ingest/raw/{txn_id}.json.enc (KMS)
  → write normalized row to Aurora donor_contributions (T1 columns encrypted or restricted schema)
  → emit DonationReceived event (T2 metadata only)
  → identity resolver (async, no payment fields)
```

**PR-18 acceptance criteria must include:** penetration-test checklist for webhook path, proof that targeting-api cannot `SELECT` donor payment fields, and documented Anedot field redaction list.

---

## 3. Emergent open-loop event architecture

### 3.1 Goal

The system should operate as an **emergent, open loop**: every actor that touches the frontend or backend informs and propagates across the entire stack, enabling continuous learning once an **xAI agent swarm** runs perpetually on AWS.

### 3.2 Actor types (all produce events)

| Actor | Example actions |
|-------|-----------------|
| Browser / donor | Page view, strike list change, ARM STRIKE, map interaction, donate click |
| Verified donor | Strike commit, ops export, endorsement share |
| PAC staff | Target curation, HITL approve/reject, ingest trigger |
| PAC volunteer | Canvass log, phone bank outcome |
| Backend workers | Cluster job complete, ingest batch, identity promotion |
| AI agents (future) | Segment proposal, match resolution, copy variant, anomaly flag |

### 3.3 Event envelope (standard)

All producers emit a common envelope to **Amazon EventBridge** (bus: `rinx-platform`):

```json
{
  "specversion": "1.0",
  "id": "uuid",
  "source": "rinx.www | rinx.api.targeting | rinx.ingest.anedot | rinx.agent.segmenter",
  "type": "StrikeListUpdated | DonationReceived | ClusterJobCompleted | AgentProposalCreated",
  "time": "ISO8601",
  "subject": "donor:{id} | district:NC-03 | job:{id}",
  "datacontenttype": "application/json",
  "data": { }
}
```

**Properties:**

- Immutable event log in S3 (Firehose or direct writer) for replay and model training
- DynamoDB or Aurora `event_cursor` for consumer offsets
- Correlation ID threads browser session → API job → agent feedback

### 3.4 High-level open-loop diagram

```mermaid
flowchart LR
  subgraph producers [Producers]
    WWW[www.rinx.win]
    API[api.rinx.win]
    ANE[Anedot webhooks]
    STAFF[Staff / nocoDB]
    AGENTS[xAI agent swarm]
  end

  subgraph bus [Event plane]
    EB[EventBridge rinx-platform]
    S3LOG[S3 event archive]
  end

  subgraph consumers [Consumers]
    AURORA[(Aurora identity + voter)]
    TARGET[Targeting refresh]
    ANALYTICS[Analytics / warehouse]
    HITL[HITL queues]
    AGENTS
  end

  WWW -->|beacon + API| API
  ANE --> API
  STAFF --> API
  API --> EB
  WWW -->|client events| EB
  EB --> S3LOG
  EB --> AURORA
  EB --> TARGET
  EB --> ANALYTICS
  EB --> HITL
  EB --> AGENTS
  AGENTS -->|proposals + resolutions| EB
```

### 3.5 Frontend instrumentation (future)

- Lightweight `rinx-events.js` batching to `POST /v1/events` or Cloudflare Worker → EventBridge
- Respect donor privacy: hash or tokenize PII in client events; full PII only server-side
- Strike list and ARM STRIKE already produce rich payloads — extend to emit `ClusterJobRequested` / `ClusterJobCompleted`

### 3.6 xAI agent swarm (future plane)

| Concern | AWS pattern |
|---------|-------------|
| Perpetual operation | ECS Fargate services + SQS pollers, or Lambda on schedule |
| Tool access | IAM roles per agent persona; read-only voter via Data API; write via gated APIs |
| Learning loop | Agents consume event archive + Aurora features; publish `AgentProposal*` events |
| Human gate | PR-16 HITL — staff approves map overlays, identity merges, public-facing changes |
| Safety | No direct production writes without approval tier; shadow mode first |

**Agent categories (initial):**

1. Identity resolver — assists Anedot fuzzy match queue
2. Segment strategist — proposes targeting refinements from donation + strike patterns
3. Data steward — monitors ingest freshness, anomaly detection on state files
4. Ops summarizer — generates field briefs from cluster outputs

### 3.7 What to build now vs later

| Now (schema / hooks only) | Later (full wire-up) |
|---------------------------|----------------------|
| Document event types in this file | EventBridge bus + rules |
| Reserve `rinx_*` table namespace in Aurora | Anedot webhook handler |
| Add `X-Correlation-Id` in targeting-api | Client event SDK |
| S3 prefix `events/` for manual archives | Agent ECS services |
| PR-15 ingest with `ingest_run` metadata | Real-time promotion jobs |

---

## 4. Advanced targeting & actionable ops (product direction)

*Captured 2026-06-11 from ops validation — live Aurora segments confirmed on NC-03 / NC-11.*

### 4.1 Enriched segmentation model (beyond party proxies)

**Today (PR-12 live on API):** VTD-level clusters from real `voter_registration` + `voter_history`; **Propensity** and **GOP Loyalty** (primary + Trump-cycle + general components) drive clustering scores; party-code proxies removed for Aurora path. Hit rating = priority score vs thresholds.

**Deferred elections (not permanent):** second primaries, specials, municipals, low-salience primaries — excluded until model tuning needs them (§4.3.5).

**Target model:** Multi-signal propensity and affinity features computed in Aurora (or feature store), fed to clustering and weighting:

| Feature class | Example rules | Use in weighting |
|---------------|---------------|------------------|
| Primary propensity | GOP registrant + voted 5/7 modeled GOP primaries → `high_gop_primary_propensity` | Upweight primary-strike segments |
| Cycle loyalty | Trump 3-cycle support proxy from primary/general patterns + ticket-split signals | Segment label + upset multiplier |
| Establishment resistance | Cross-cycle anti-incumbent primary behavior | Establishment-lean downweight |
| Turnout uplift | General-only vs primary+general voters | Channel recommendation (doors vs digital) |
| Donor overlay | Anedot donor matched to segment geography (staff plane) | Segment priority boost |

**Design constraints:**

- Features computed **server-side** from state voter files (see §4.2.1 data posture).
- Versioned feature sets (`feature_set_id`, `ingest_run_id`) so strikes are reproducible and auditable.
- Agent swarm (§3.6) proposes new weights; HITL (PR-16) gates production weight changes.

### 4.2 Actionable ops plane (geography-first exports)

Users and field ops need **rich geographic context** in an actionable format. Minimum export/schema per segment:

| Field | Source | Actionable use |
|-------|--------|----------------|
| `cdId` | registration | Congressional target |
| `county_desc` / FIPS | registration | County chair routing |
| `vtd_abbrv` / precinct | registration | Precinct captain lists |
| `census_block` / tract (aggregated) | geocode pipeline or state file | Walk-list density, mail zones |
| `segmentId` / cluster label | targeting-api | Strike brief vocabulary |
| `voterCount` | aggregate only | Scale / budget |
| `hitRating` / `priorityScore` | model | HOT/WARM/COLD triage |
| `recommendedChannel` | model | doors / mail / digital |
| `linkedCandidates` | strike list | WHO alignment |
| `geojson` or centroid | VTD union | Map overlay (PR-16 HITL) |

#### 4.2.1 Voter data posture (public record, not blanket PII)

RINX policy — *reference for engineering and compliance review per state:*

| Concept | RINX treatment |
|---------|----------------|
| **State voter rolls + history** | Generally **public record** in most states; purchasable from SoS for de minimis fees. RINX qualifies as a bonafide political organization where required. |
| **Sensitivity class** | **Public-sensitive** — not treated as PII in the GDPR/CPPA sense. Primary sensitivity: **residential addresses** on registration files. |
| **Per-state ingest** | Review each state's file layout on every mirror (`ingest_run` metadata). If any state surfaces unexpected private fields, **redact before public-facing surfaces** — anticipate this rarely. |
| **Anedot / FEC donor data** | **Strict tier** — payment-adjacent fields possible (CC# last-4, etc.); T0 redacted at ingest; T1 staff-backend only; breach-hardened ingest (§2.8). |
| **Public www (`www.rinx.win`)** | **Aggregate-first by product design** — segment × geography × counts; keeps donor UX simple and limits blast radius. |
| **Staff / field ops plane (PR-14)** | May expose **record-level voter data** where state law and RINX authorization allow — walk lists, phones, canvass tools. Not blocked by a blanket “no PII” rule for voter files. |

**Excluded from anonymous public www exports (default):** individual name, street address, DOB, state voter ID, phone, email — mainly because the **public strike UI** is aggregate, not because voter files are universally classified as PII.

**Delivery formats:**

1. **Browser** — segment cards + map overlay (aggregates only)
2. **Ops export** — CSV / print brief: segment × county × VTD × counts × hit × channel
3. **Staff API** — `GET /v1/segments/{jobId}/ops-export` (authenticated, rate-limited)
4. **Future** — nocoDB staff plane (PR-14) for HITL-enriched briefs

**Aurora schema extensions (proposed):**

- `voter_features_vtd` — materialized VTD feature rows (refreshed on ingest)
- `segment_job` / `segment_job_output` — persisted strike results + feature version
- `geo_vtd` — VTD → county, precinct label, optional census tract/block group

### 4.3 State voter file heterogeneity (PR-10 / PR-15)

**There is no national voter-file standard.** Each Secretary of State (or vendor) publishes registration and voting history in its own layout. RINX must treat **per-state ingest as a routed pipeline**, not one ETL template.

**Classification is discovery-driven.** Until we obtain a specific state’s files and inspect them (headers, row grain, key columns, file count, encoding), we **do not** assign a layout class or ingest handler. The three formats in §4.3.2 are a **post-inspection taxonomy** — broad buckets, not something we guess before opening the data.

#### 4.3.1 Per-state onboarding workflow

| Step | Action |
|------|--------|
| 1 | Acquire sample or full statewide file(s) from SoS (or vendor); upload to S3 under `s3://…/{state}/` |
| 2 | Inspect + validate (header match, row grain, ID uniqueness) — pattern: `scripts/validate-nc-*.ps1` per state |
| 3 | **Classify** into one of three broad ingest formats (§4.3.2); record findings in `rinx_states.layout_notes` |
| 4 | Implement or reuse `ingest_handler`; set `active = true` only after successful trial load |
| 5 | Production refreshes: upload new SoS files → PR-15-style ingest → `rinx_ingest_runs` |

`layout_class` and `ingest_handler` stay **NULL** on `rinx_states` until step 3 is complete.

#### 4.3.2 Broad ingest formats (assigned after inspection)

| Class | Plain language | What inspection usually reveals | Ingest implication |
|-------|----------------|--------------------------------|-------------------|
| **`merged_reg_history`** | **Pre-merged** | One main SoS file already combines registration + vote history | Single S3 key; handler maps into RINX registration/history semantics |
| **`split_reg_history`** | **Requires merge** | Separate reg and history file(s); join required | Multiple S3 keys, multiple loads, join on state voter ID. **NC** — first confirmed case (`nc_split_tab`) |
| **`special_case`** | **Special case** | Layout only clear after deep inspection — county drops, manifests, bad encodings, non-standard keys | Dedicated handler; may need pre-processing or staff/HITL sign-off |

NC is the **first state we opened and classified** (requires merge). The next state might be pre-merged or special case — **we will not know until we look.**

#### 4.3.3 RINX metadata contract (`rinx_states`)

Per-state profile is stored in Aurora (see `migrations/002_state_ingest_profiles.sql`):

| Column | Purpose |
|--------|---------|
| `reg_format` / `history_format` | Expected S3 object keys (history may be `NULL` for merged states) |
| `layout_class` | **NULL until inspected**, then one of: `merged_reg_history` (pre-merged), `split_reg_history` (requires merge), `special_case` |
| `ingest_handler` | **NULL until handler exists** — Python module for ingest router (e.g. `nc_split_tab`) |
| `layout_notes` | Inspection findings: SoS layout reference, file list, key columns, quirks, legal/retention |

**Ingest router (future):** `services/nc-ingest/` generalizes to `services/state-ingest/` — read active row from `rinx_states`, dispatch handler, log to `rinx_ingest_runs` with `state_code` + `file_type`.

#### 4.3.4 Normalization target (national layer)

Regardless of source layout, downstream features (PR-11, PR-12, Anedot match) consume a **consistent semantic model**:

- Registration snapshot per voter (status, party, districts, VTD, …)
- History events per voter × election (method, party ballot, …)
- `rinx_voter_identity` + views (`v_rinx_voter_registration`, `v_rinx_voter_history`) bridge state-native tables to multi-state queries

State-native tables may remain (`voter_registration` / `voter_history` for NC) or gain per-state partitions later; **handlers** are responsible for mapping SoS columns → RINX contract.

#### 4.3.5 Operational rules

1. **Do not pre-classify states** — add a `rinx_states` row when a state is on the roadmap, but leave `layout_class` / `ingest_handler` empty until files are inspected.
2. **Review layout on every new state** — document inspection results in `layout_notes` before first load; add `validate-{state}-*.ps1` alongside NC validators.
3. **Never assume NC column names** in shared SQL — parameterize by `source_state` and handler output.
4. **`special_case` states** get explicit staff sign-off on transform logic (FEC counsel + data steward).
5. **PR-15 today** — NC only (`requires merge`, handler `nc_split_tab`); upload to S3 → `run-nc-ingest.ps1`. No auto-pull from SoS.

### 4.4 Bleeding-edge (additional placeholders)

- Multi-state expansion beyond NC (partition strategy, unified identity)
- Real-time strike coordination / field ops mesh
- Federated learning on segment models without exporting raw PII
- Advanced simulation and counterfactual targeting
- Public transparency layer with redacted aggregates

---

## 5. Roadmap linkage

| PR / phase | Item | This document |
|------------|------|---------------|
| PR-10 | Multi-state schema + per-state layout profiles | §4.3, `002_state_ingest_profiles.sql` |
| PR-15 | S3 → Aurora state ingest + `ingest_run` | §2.6, §4.3 (NC `split_reg_history` first) |
| PR-12 | History-rich clustering features | §4.1 |
| PR-16 | HITL commit gate | §3.6 agent + staff approval |
| PR-17+ (proposed) | EventBridge bus + event archive | §3 |
| PR-18+ (proposed) | Anedot webhook + identity resolver + §2.8 security gates | §2, §2.8 |
| PR-22+ (proposed) | Donor data breach hardening audit (WAF, KMS, IAM split, monitoring) | §2.8.2 |
| PR-19+ (proposed) | xAI agent swarm on ECS | §3.6 |
| PR-20+ (proposed) | Enriched propensity features (primary cycles, loyalty proxies) | §4.1 |
| PR-21+ (proposed) | Non-PII ops export (county/VTD/census/precinct) | §4.2 |

Update [ARCHITECTURE-AND-OPS.md](./ARCHITECTURE-AND-OPS.md) §11 when PR numbers are assigned in `docs/ROADMAP-*.md`.

---

*Maintained alongside ARCHITECTURE-AND-OPS.md — publish both via `publish-ops-docs.ps1`.*