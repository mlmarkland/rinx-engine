# Task 12 — Paywall audit + supporter session v0

| Field | Value |
|-------|-------|
| **Date** | 2026-06-13 |
| **Status** | Approved — Option B (client gates + Aurora session v0) |
| **Owner** | Eng |
| **Repo** | `C:\dev\rinx` |
| **Implements** | Task 12 (1A plan §7 paywall audit) |
| **Extends** | `2026-06-14-1a-agency-pinball-loop-design.md` §7 · `2026-06-14-operator-doctrine-design.md` §4 |
| **Unlocks** | PR-17 donor ingest (webhook links to existing sessions) |
| **Parallel** | PR-17 event plane · Task 13 metrics |

---

## 1. Executive summary

Task 12 aligns www paywall gates with the 1A doctrine and stops treating **presentation gradient** (operator vs legacy) and **patron verification** (paid supporter) as one boolean.

**Locked product decisions:**

1. **Any completed contribution ≥ $1** → `verified` (patron tier). The $47/month link remains a **recommended** striker tier, not a verification gate.
2. **Verification = patron identification only.** Verified legacy donors stay in soft presentation until they explicitly upgrade to operator.
3. **Live ammunition** (live NC ARM, full ops export, intel packet persistence) requires **`role === operator` AND `verified`**.
4. **Agency spectacle** (FIND, strike list, FIX map, FINISH preview/demo) is free for **operators**; legacy users never see operator verbs or FINISH mount.
5. **Server-backed supporter session v0** on Aurora replaces `localStorage` as source of truth for role, verification, and strike list. Client storage becomes a cache only.

This is **Option B**: ship paywall honesty and minimal durable identity in one task; PR-17 adds Anedot webhook truth and staff dashboards without re-architecting gates.

---

## 2. State model

### 2.1 Orthogonal dimensions

| Dimension | Field | Values | Set by |
|-----------|-------|--------|--------|
| Presentation | `role` | `unset` → `operator` \| `legacy` | Sort modal, operate link, support-only downgrade, confirmed hero FIND upgrade |
| Patron tier | `verified` | `false` \| `true` | Anedot return (interim) · API verify endpoint · PR-17 webhook |
| Provenance | `role_source` | `sort_modal_choose`, `operate_link`, … | Same as today `rinxRoleSource` |
| Verify provenance | `verify_source` | `anedot_return`, `api_webhook`, `staff_manual` | Server only |
| Experiment | `cohort_seed` | JSON subset | First visit; optional mirror of `rinxAgencyCohort` |

### 2.2 Paywall matrix

| | Unverified | Verified (≥ $1) |
|--|------------|-----------------|
| **Legacy** | CONTRIBUTE path; operator sections hidden | Patron chip; **no** strike list UI, ARM, or FINISH |
| **Operator** | FIND · strike list · FIX map · FINISH **preview** (demo ARM path) | Live ARM · full export · intel persistence |

### 2.3 Gate functions (binding)

```javascript
// Client mirrors server truth after /supporter/me
function isOperator(role) { return role === 'operator'; }
function isPatron(verified) { return verified === true; }
function canArm(role, verified) { return isOperator(role) && isPatron(verified); }
function canExportOps(role, verified) { return canArm(role, verified); }
function canBuildStrikeList(role) { return isOperator(role); } // free for operators per §7
```

Server **re-validates** `canArm` on `POST /v1/cluster/run` when `supporter_session_id` is present (soft enforcement v0: log + reject if unverified non-operator; hard enforce in PR-17).

### 2.4 State machine (combined)

```
[no cookie]
  └─► POST /v1/public/supporter/session → mint session_id + Set-Cookie

unset + unverified
  └─► sort → operator|legacy (unchanged verified)

legacy + unverified
  ├─► donate ≥$1 → legacy + verified
  └─► operate link → operator + unverified

legacy + verified
  └─► operate link → operator + verified (no re-donate)

operator + unverified
  ├─► donate ≥$1 → operator + verified
  └─► support only → legacy + unverified

operator + verified
  └─► support only → legacy + verified
```

---

## 3. Architecture

### 3.1 Components

| Layer | Module / artifact | Responsibility |
|-------|-------------------|----------------|
| **DB** | `staff_ops.supporter_sessions` | Durable session row |
| **DB** | `staff_ops.donor_verifications` | Append-only verify events (PR-17 fills via webhook) |
| **API** | `supporter_session.py` | CRUD session, verify, migrate |
| **API** | `main.py` routes `/v1/public/supporter/*` | Public endpoints |
| **Edge** | `functions/api/[[path]].js` | Extend allowlist; forward `Cookie` + `Set-Cookie` |
| **www** | `js/supporter-session.js` | **New.** Boot: cookie → `/me`; sync writes |
| **www** | `js/main.js` | Read `rinoManager` state from session module |
| **www** | `js/agency-sort.js` | Role changes → `PATCH /supporter/me` |
| **www** | `js/targeting-engine.js` | `canArm()` from session; pass `sessionId` on ARM |
| **www** | `js/supporter-ui.js` | **New.** Patron chip, mode chip, settings drawer |
| **www** | `index.html` | Replace `#donor-status` block with chips + drawer trigger |

### 3.2 Boot order (updated)

```
DOMContentLoaded
  → supporter-session.js: ensureSession() → GET /api/v1/public/supporter/me
  → hydrate local cache; apply role + verified to rinoManager + gates
  → agency-ab: cohort
  → agency-sort: sort UI if role unset
  → agency-gates / agency-copy / agency-ab hero
  → main.js initDonorSystem (reads session, not hardcoded flags)
```

### 3.3 Data flow

```
Browser (www.rinx.win)
  │  HttpOnly cookie: rinx_sid=<uuid>
  │  same-origin fetch → /api/v1/public/supporter/me
  ▼
Cloudflare Pages Function (proxy)
  │  forwards Cookie, Set-Cookie
  ▼
api.rinx.win (ECS FastAPI)
  │  reads/writes staff_ops.supporter_sessions
  ▼
Aurora PostgreSQL
```

**No Cloudflare KV/D1 as primary store.** Aurora is already the staff/donor plane; one database avoids split-brain. Optional later: edge cache of session snapshot (not v0).

---

## 4. Database schema (migration 015)

**File:** `services/targeting-api/migrations/015_supporter_sessions.sql`  
**Apply:** `scripts/apply-supporter-sessions-migration.ps1` (single-statement pattern per RDS Data API)

```sql
CREATE TABLE IF NOT EXISTS staff_ops.supporter_sessions (
  session_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role              TEXT NOT NULL DEFAULT 'unset'
    CHECK (role IN ('unset', 'operator', 'legacy')),
  role_source       TEXT,
  verified          BOOLEAN NOT NULL DEFAULT false,
  verified_at       TIMESTAMPTZ,
  verify_source     TEXT,
  verify_amount_usd NUMERIC(10,2),
  verify_recurring  BOOLEAN,
  cohort_seed       JSONB,
  strike_list       INTEGER[] NOT NULL DEFAULT '{}',
  last_job_id       TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_supporter_sessions_last_seen
  ON staff_ops.supporter_sessions (last_seen_at DESC);

CREATE TABLE IF NOT EXISTS staff_ops.donor_verifications (
  verification_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID REFERENCES staff_ops.supporter_sessions (session_id),
  source            TEXT NOT NULL,
  amount_usd        NUMERIC(10,2),
  recurring         BOOLEAN,
  external_id       TEXT,
  metadata_json     JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_donor_verifications_session
  ON staff_ops.donor_verifications (session_id, created_at DESC);
```

**PII rule:** No email/name in v0 unless PR-17 Anedot payload provides it under existing FEC allowance. Store `external_id` hash optional.

---

## 5. API contract

Base path: `/v1/public/supporter` (proxied at `https://www.rinx.win/api/v1/public/supporter/*`).

### 5.1 `POST /session`

Mint session if no valid cookie. Idempotent when valid `rinx_sid` sent.

**Response 200:**

```json
{
  "ok": true,
  "sessionId": "uuid",
  "role": "unset",
  "verified": false,
  "strikeList": [],
  "cohortSeed": null
}
```

**Headers:** `Set-Cookie: rinx_sid=<uuid>; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`

### 5.2 `GET /me`

Load session from cookie. 401 → client calls `POST /session`.

**Response 200:** same shape + `roleSource`, `verifiedAt`, `verifyAmountUsd` (if verified).

### 5.3 `PATCH /me`

Partial update. Allowed fields: `role`, `roleSource`, `strikeList`, `cohortSeed`, `lastJobId`.

**Validation:**

- `role` must be `operator` or `legacy` (not `unset` after first sort)
- `strikeList` only accepted when `role === operator` (else 400)
- Server does not auto-set `verified` on role change

### 5.4 `POST /verify`

Called after Anedot return (client reads URL params, server records truth).

**Body:**

```json
{
  "amountUsd": 1.0,
  "recurring": false,
  "source": "anedot_return",
  "externalId": null
}
```

**Rules:**

- `amountUsd >= 1` → set `verified=true`, `verified_at=now()`, insert `donor_verifications` row
- Does **not** change `role`
- Returns updated `/me` payload

**PR-17:** Webhook handler calls same internal `mark_verified(session_id | anedot_donor_key, ...)` helper.

### 5.5 Rate limits

Apply existing origin rate-limit middleware. `/session` and `/me` capped per IP (e.g. 60/min). `/verify` stricter (10/min).

---

## 6. Cloudflare proxy changes

**File:** `functions/api/[[path]].js`

- Extend `ALLOWED` to include:
  - `/v1/public/supporter/session`
  - `/v1/public/supporter/me`
  - `/v1/public/supporter/verify`
- Forward `Cookie` from incoming request
- Pass through `Set-Cookie` from API response (do not strip)

---

## 7. Client changes

### 7.1 Remove dev bypass

**File:** `js/main.js`

```javascript
// DELETE or set false:
let isDonor = true;
let isVerified = true;
```

`RinoStrikeManager` constructor reads `SupporterSession.getState()` instead of `localStorage.rinxDonorVerified` alone.

### 7.2 localStorage migration (one-time)

On first successful `/me` after deploy:

| Old key | Action |
|---------|--------|
| `rinxRole` | If server `role=unset`, PATCH once |
| `rinxRoleSource` | PATCH `roleSource` |
| `rinxDonorVerified` | If true, call `POST /verify` with `source: localStorage_migration` only if no server verified (audit row) |
| `strikeList` | PATCH if operator |
| `rinxAgencyCohort` | PATCH `cohortSeed` subset |

Then stop writing role/verified/strikeList to localStorage (read-through cache optional).

**Stay client-only:** `rinxFindAttentionLoops`, `rinxSortSeen`, plunger seen, HTML version keys.

### 7.3 Copy changes

| Old | New |
|-----|-----|
| Verify with $47+ to unlock strike list | Add targets to your strike list (operator) |
| Verify with $47+ to arm | Verify with a contribution to arm live segments |
| ✓ Verified Donor | ✓ Patron (in patron chip only) |

### 7.4 UI: patron chip + mode chip

**Location:** Donate rail (sticky) or nav right.

| Chip | Legacy unverified | Legacy verified | Operator unverified | Operator verified |
|------|-------------------|-----------------|---------------------|-------------------|
| **Patron** | `Support the fight` link | `✓ Patron` | `Become a patron` | `✓ Patron` |
| **Mode** | `Patron view` | `Patron view` · upgrade link | `Operator console` | `Operator console` |

Patron chip never shows STRIKE/ARM language. Mode chip on legacy includes `Operate the console →`.

### 7.5 UI: settings drawer (`#supporter-settings`)

Nav control opens drawer:

- **Presentation:** current mode + switch CTA
- **Patron status:** verified / not · donate CTA
- **Strike list count** (operator only)
- **Ammunition:** Preview vs Live (derived from `canArm`)
- **Support only** (operator → legacy downgrade, spec §5.4)

No login, no email field in v0.

### 7.6 Hero FIND on legacy

**Change:** Confirm modal before role upgrade:

> Switch to the operator console? You'll see strike tools and accountability research workflows.

Cancel = stay legacy. Confirm = `PATCH role=operator`, `roleSource=hero_find_upgrade`.

---

## 8. Anedot integration (v0 interim)

1. User completes checkout on Anedot (any amount ≥ $1).
2. Return URL: `https://www.rinx.win/?donated=1&amount={amount}` (existing pattern).
3. `checkAnedotReturn()` → `SupporterSession.verifyFromReturn(params)` → `POST /api/v1/public/supporter/verify`.
4. Toast: `Thank you — patron status recorded.` (not "operator unlocked").
5. Reapply gates; **role unchanged**.

**PR-17 addendum:** Anedot server webhook → match by `external_id` or email hash → verify session; idempotent on duplicate events.

---

## 9. Edge cases

| Case | Behavior |
|------|----------|
| Legacy donates $1 | `verified=true`, `role=legacy`, patron chip only |
| Legacy verified → operate link | `role=operator`, `verified` unchanged |
| Operator unverified ARMs | Blocked client-side; server rejects if bypassed |
| Operator → support only | `role=legacy`, `verified` unchanged, strike list hidden not deleted |
| Invalid/expired cookie | `POST /session` mints new row; role `unset`; modal returns |
| User clears site data | New session; re-sort; strike list empty unless PR-17 email merge later |
| Donate on phone, browse desktop | Unverified on desktop until webhook/email merge (PR-17) |
| Spoof `localStorage` | Irrelevant when server is source of truth; ARM should include session id |
| Chargeback/refund | PR-17 sets `revoked_at`; `/me` returns `verified=false` |
| `amount=0.50` return param | `/verify` returns 400; stay unverified |
| Corrupt `role` in DB | Treat as `unset`; re-show sort once per session |
| Verified legacy deep-link `#targeting-engine` | Section hidden; toast + operate CTA |

---

## 10. Task 12 vs PR-17 boundary

| Deliverable | Task 12 (this spec) | PR-17 |
|-------------|---------------------|-------|
| Paywall matrix + UI chips/drawer | ✓ | — |
| Remove hardcoded verify bypass | ✓ | — |
| `supporter_sessions` table + API | ✓ | consumes |
| `donor_verifications` table | ✓ schema | ✓ webhook writes |
| Anedot return verify | ✓ | — |
| Anedot webhook | stub hook only | ✓ |
| Site action events (ARM, export, strike add) | log stub optional | ✓ |
| nocoDB dashboard | — | ✓ |
| Email magic-link account merge | — | future PR-17b |

---

## 11. Testing

### 11.1 Unit / script

- Extend `scripts/test-agency-loop.mjs` — gate helpers `canArm(role, verified)`
- **New** `scripts/test-supporter-session-api.mjs` — session mint, PATCH role, verify $1, reject $0.50
- Update `scripts/test-www-flows.mjs` — four cells: legacy/operator × unverified/verified (mock API or live)

### 11.2 Playwright matrix (required)

| Test | Assert |
|------|--------|
| Legacy unverified | No strike buttons; patron CTA visible |
| Legacy verified | Patron chip; no ARM; operate link works |
| Operator unverified | Strike list works; ARM disabled; preview FINISH OK |
| Operator verified | ARM succeeds via proxy |
| Anedot return `?amount=1` | Patron chip; role unchanged |
| Settings drawer | Shows correct mode + tier |

### 11.3 API

- `python -m unittest test_supporter_session.py` (new)

---

## 12. Rollout

1. Apply migration 015 to Aurora staging
2. Deploy API with supporter routes (dark: unused)
3. Deploy www with `supporter-session.js`; feature flag `RINX_SESSION_V0=1` in `lazy-bundles` or env meta
4. Extend CF proxy allowlist
5. Enable flag; run Playwright matrix against staging then www
6. Bump asset version; update `LATEST-STATUS.json` Task 12 complete
7. `publish-ops-docs.ps1`

**Rollback:** Disable flag; fall back to localStorage reads in `supporter-session.js`; sessions table harmless.

---

## 13. Success criteria

1. No hardcoded `isDonor=true` / `isVerified=true` in production bundle.
2. Verified legacy donor sees patron chip and soft copy only — no ARM/FINISH/strike list.
3. Verified operator can live ARM; unverified operator cannot.
4. Any `$1+` Anedot return sets server `verified=true` without changing `role`.
5. Role + patron tier visible in settings drawer without devtools.
6. `strikeList` and `role` survive refresh via cookie + Aurora (same browser).
7. `scripts/test-www-flows.mjs` passes four-cell matrix on staging.

---

## 14. Out of scope

- Email/password accounts
- Cross-device identity merge (PR-17b)
- nocoDB donor dashboard
- Changing $47 Anedot product SKUs
- Voter PII in session rows
- CF KV / D1 as primary store

---

## 15. Implementation plan pointer

After approval of this spec, invoke **writing-plans** to produce:

- PR-12a: API + migration + proxy
- PR-12b: www client + UI + tests
- PR-12c: deploy + LATEST-STATUS bump

---

*FEC: RINX PAC · C00950824 · Independent expenditure only. Verification = patron support record, not coordination with candidates.*