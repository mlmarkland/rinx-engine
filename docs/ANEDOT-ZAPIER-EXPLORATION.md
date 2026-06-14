# Anedot + Zapier exploration — RINX PAC

| Field | Value |
|-------|-------|
| **Status** | Exploration / decision doc (not implementation) |
| **Related** | PR-17 donor ingest · Task 12 supporter verify · webhook stub live |
| **FEC** | RINX PAC · C00950824 · Independent expenditure only |
| **Last updated** | 2026-06-14 |
| **Session capture** | `infra/SESSION-LATEST.json` · Grok `019ec48a-d8d7-79a0-b3cd-4fe3153ba78d` |
| **PR** | [#57](https://github.com/mlmarkland/rinx-engine/pull/57) |

---

## Executive answer (programmatic action pages & inline embeds)

**Can an agent (or Zapier) automatically create new Anedot action pages?**

**No.** Anedot page creation is a **dashboard / Integrations** workflow (Donation Page Builder). There is no documented public REST API for “create action page,” and the [Zapier Anedot app](https://zapier.com/apps/anedot/integrations) exposes **triggers only** — no actions to create or edit pages.

**Can an agent programmatically wire donate UX on www.rinx.win?**

**Yes — partially, after a human creates the page in Anedot.**

| Capability | Agent / code | Zapier | Human (Anedot owner) |
|------------|--------------|--------|----------------------|
| Create action page in Anedot | ✗ | ✗ | ✓ (dashboard) |
| Copy share URL / embed snippet from Anedot | ✗ (no API) | ✗ | ✓ |
| Add/update links on www (`secure.anedot.com/rinx/{slug}?…`) | ✓ | ✗ | — |
| Inline “enriched” donate container on www | ✓ *if* embed HTML/JS exists in repo manifest | ✗ | Must publish page + provide snippet first |
| Receive donation events → RINX API | ✓ direct webhook (preferred) | ✓ interim bridge | Configure webhook in Anedot |

**RINX today:** www uses **outbound links only** (no iframes/embeds) to `https://secure.anedot.com/rinx/donate-1` with URL parameters (`amount`, `recurring`, `frequency`, return `donated=1`). Patron verify uses Anedot return params → `POST /v1/public/supporter/verify` (`source: anedot_return`). Server truth for PR-17 will be `POST /v1/ingest/anedot/webhook` (validation stub deployed).

**COG gate:** Creating Anedot account-level resources (new pages, webhook secrets, payout) requires **`anedot_owner`** human action per `infra/cog-gate-catalog.json`. Agents may edit www wiring; they must not impersonate the Anedot account owner.

---

## 1. What Zapier provides (Anedot app)

Source: [Zapier — Anedot integrations](https://zapier.com/apps/anedot/integrations)

### Triggers (inbound from Anedot)

| Trigger | When it fires | Required config |
|---------|---------------|-----------------|
| **AP Donation Completed** | Action Page donation completes | Account UID; optional Action Page ID |
| **Donation Refunded/Voided** | Refund or void | Account UID; optional Action Page ID |
| **Submission Created** | Form / submission event | Account UID; optional Action Page ID |

### Actions (outbound to Anedot)

**None listed.** Zapier cannot create pages, update amounts, or push config into Anedot.

### Popular downstream targets (examples)

Salesforce, Google Sheets, Notion, HubSpot, Mailchimp, monday.com, QuickBooks Online, NationBuilder, Gmail, Airtable — useful as **interim** staff tooling before PR-17 lands in Aurora.

---

## 2. What RINX already has (prefer this over Zapier for ingest)

| Piece | URL / path | State |
|-------|------------|-------|
| Anedot webhook (validation stub) | `https://api.rinx.win/v1/ingest/anedot/webhook` | Live — `anedot_webhook.py`, secret `rinx-anedot-webhook` |
| Supporter verify (return URL) | `POST /v1/public/supporter/verify` | Live — interim patron tier |
| Full donor ingest + identity | PR-17 | Designed — see `infra/FUTURE-ARCHITECTURE.md` §2 |
| www donate links | `index.html`, `js/main.js`, `endorsements.json`, … | Link-only to `donate-1` |

**Recommendation:** Point Anedot’s native **Webhooks** integration at `api.rinx.win` for production ingest. Use Zapier only where non-engineering staff need spreadsheets, email, or CRM **before** PR-17 dashboards exist — or for one-off experiments. Zapier adds cost, latency, and another PII processor in the path.

---

## 3. Ten RINX-oriented Zapier use cases

Each row: **Zap shape** → **RINX outcome** → **Long-term owner**.

### UC-1 — Webhook bridge to RINX API (interim PR-17)

- **Zap:** AP Donation Completed → Webhooks by Zapier → `POST https://api.rinx.win/v1/ingest/anedot/webhook` (custom payload map).
- **Outcome:** Donation events hit RINX before full PR-17 handler; stub returns 200 for validation; later swap handler without changing Anedot if native webhook already points here.
- **Owner:** Engineering (then retire Zap when native webhook + PR-17 ingest is complete).
- **Note:** Prefer **Anedot → api.rinx.win direct** and skip this Zap entirely when possible.

### UC-2 — Patron verify alert (ops smoke test)

- **Zap:** AP Donation Completed → Gmail / Slack → “$47 recurring — match session when PR-17 live.”
- **Outcome:** Human-visible signal that checkout works; cross-check against `verify_source=anedot_return` in supporter API logs.
- **Owner:** Ops until PR-17 staff view exists.

### UC-3 — Treasurer / FEC compliance email

- **Zap:** AP Donation Completed → Gmail → formatted row (amount, date, employer/occupation if present in trigger payload).
- **Outcome:** Same-day treasurer awareness; not a substitute for Anedot/FEC export.
- **Owner:** Treasurer (`owner:human`); agent may template email body only.

### UC-4 — Google Sheets contribution ledger

- **Zap:** AP Donation Completed → Google Sheets → append row.
- **Outcome:** Lightweight ledger for finance until `donor_contributions` in Aurora (PR-17).
- **Owner:** Treasurer + engineering migration plan to DB.

### UC-5 — Refund / void reversal

- **Zap:** Donation Refunded/Voided → Sheets update row **or** Webhooks POST to future `/v1/ingest/anedot/refund` with transaction id.
- **Outcome:** Patron `verified` may need reversal logic in PR-17; Zap can flag treasurer until API handles idempotent void.
- **Owner:** Engineering (PR-17); Zap is interim.

### UC-6 — Submission Created (petitions, lead forms)

- **Zap:** Submission Created → Airtable / Notion / monday.com item.
- **Outcome:** Non-donation conversions tracked for comms staff.
- **Owner:** Comms staff; link to Segment Studio audiences later (PR-18).

### UC-7 — monday.com / staff task queue

- **Zap:** AP Donation Completed (filter amount ≥ $250) → monday.com “Major donor follow-up.”
- **Outcome:** HITL outreach for high-value gifts without building custom UI first.
- **Owner:** Field staff.

### UC-8 — Email list sync

- **Zap:** AP Donation Completed → Mailchimp / ActiveCampaign / Brevo → add/update subscriber with tags (`donor`, `recurring`, `amount-tier`).
- **Outcome:** List growth for IE messaging; must respect FEC/opt-in rules and minimize PII in Zap logs.
- **Owner:** Comms + treasurer policy.

### UC-9 — Political CRM

- **Zap:** AP Donation Completed → NationBuilder / HubSpot contact + donation activity.
- **Outcome:** CRM for relationship staff; national voter DB remains source of truth in Aurora (PR-17), not the CRM.
- **Owner:** Comms / political director.

### UC-10 — QuickBooks Online

- **Zap:** AP Donation Completed → QBO sales receipt or deposit line.
- **Outcome:** Accounting sync; reconcile against Anedot payout reports monthly.
- **Owner:** Treasurer.

---

## 4. Zapier vs direct Anedot webhook

```mermaid
flowchart LR
  subgraph preferred [Preferred — PR-17]
    A[Anedot] -->|signed POST| B[api.rinx.win /v1/ingest/anedot/webhook]
    B --> C[Aurora donor_contributions]
    B --> D[Supporter verify / identity resolver]
    B --> E[EventBridge — future]
  end

  subgraph interim [Interim — Zapier]
    A2[Anedot] -->|Zap trigger| Z[Zapier]
    Z --> S[Sheets / Gmail / CRM]
    Z -->|optional| B
  end
```

| Criterion | Direct webhook | Zapier |
|-----------|----------------|--------|
| Latency | Low | Higher |
| PII surface | RINX + Anedot | + Zapier subprocessors |
| FEC audit trail | One pipeline | Multiple vendors |
| Engineering control | Full (PR-17) | Limited mapping |
| Non-dev staff tools | Needs PR-17 UI | Fast Sheets/CRM |
| Create Anedot pages | ✗ | ✗ |

---

## 5. Programmatic www wiring (what the agent *can* do)

Anedot documents **URL parameters** and **share** flows for action pages ([Action Pages help](https://help.anedot.com/knowledge/action-pages), [URL parameters](https://help.anedot.com/knowledge/url-parameter)). Anedot generally recommends **hosted pages or custom domains** over iframes for conversion ([custom domains vs iframes](https://www.anedot.com/blog/learn-why-custom-domains-perform-better-than-iframes)).

### 5.1 Link mode (current — recommended default)

Human creates `strike-nc` (example) in Anedot dashboard → slug `https://secure.anedot.com/rinx/strike-nc`.

Agent updates repo in one PR:

- `index.html` hero / grid donate cards
- `js/main.js` / `js/rinx-features.js` / `js/agency-ab.js` constants
- `endorsements.json` per-candidate `donate` URLs
- Return URL params for verify: `?donated=1&amount=…` (already handled in `js/supporter-session.js`)

**Fully automatable** via manifest-driven build (proposed, not implemented):

```json
{
  "account": "rinx",
  "defaultPage": "donate-1",
  "pages": {
    "donate-1": {
      "slug": "donate-1",
      "label": "General strike fund",
      "presets": [
        { "amount": 47, "recurring": true, "frequency": "monthly" },
        { "amount": 100 },
        { "amount": 250 }
      ]
    },
    "strike-nc": {
      "slug": "strike-nc",
      "label": "NC strike segment",
      "presets": [{ "amount": 47 }]
    }
  }
}
```

Build script would expand presets → `href` strings; agent edits JSON + HTML slots, not Anedot.

### 5.2 Inline enriched container mode

If Anedot provides an **embed snippet** (script tag, widget div, or “enriched container” markup) when sharing a page:

1. Human copies snippet from Anedot **Share** UI after page publish.
2. Human or agent stores snippet in repo (e.g. `partials/anedot-strike-nc.html` or manifest field `embedHtml`).
3. Agent inserts container into `index.html` or a section component and deploys via `scripts/build-deploy.mjs` → Cloudflare Pages.

**Agent cannot generate the snippet without the human-published page.** There is no API to fetch embed HTML by slug.

### 5.3 Custom domain mode

Anedot supports custom donate domains (e.g. `give.rinx.win`) configured in Anedot DNS settings. Agent can update DNS (Cloudflare) **after** `anedot_owner` completes Anedot-side setup; still not “create page via API.”

---

## 6. Security & FEC notes

- **PII:** Treat Zapier as **T1-adjacent** — donor email/name in Zap logs. Prefer direct webhook + redaction map in `FUTURE-ARCHITECTURE.md` §2.8.
- **Webhook secret:** AWS Secrets Manager `rinx-anedot-webhook`; rotation is `anedot_owner` + engineering deploy.
- **Idempotency:** PR-17 must dedupe on Anedot `transaction_id`; Zaps should not double-insert on replay.
- **Independent expenditure:** No coordinated conduit messaging; donation CTAs stay PAC-owned copy.

---

## 7. Decision matrix

| Need | Do now | Defer |
|------|--------|-------|
| Validate Anedot webhook URL | ✓ Native webhook → `api.rinx.win` (done) | — |
| Treasurer daily visibility | Zap UC-3 or UC-4 (interim) | PR-17 staff aggregates |
| CRM / email lists | Zap UC-8 / UC-9 if staff-ready | PR-18 messaging plane |
| New strike landing page on www | Human creates Anedot page → agent PR updates links/manifest | Auto-create page via API (unavailable) |
| Inline donate on homepage | Human provides embed → agent adds partial | Zapier (no benefit) |
| Production donor DB | Implement PR-17 | Permanent Zapier as system of record |

---

## 8. Suggested next issues (out of scope for this doc PR)

1. **PR-17 implementation** — replace validation stub with signed ingest + `donor_verifications`.
2. **`anedot-pages.json` + build step** — single source for donate URLs (reduces scattered hardcoding).
3. **Optional embed slot** in `index.html` behind feature flag — only if conversion testing beats link-out.
4. **Retire Zapier bridge** once PR-17 + treasurer export path exists.

---

## References

- [Zapier — Anedot](https://zapier.com/apps/anedot/integrations)
- [Anedot — Webhooks](https://help.anedot.com/knowledge/webhooks)
- [Anedot — Zapier](https://help.anedot.com/knowledge/zapier)
- [Anedot — Share an action page](https://help.anedot.com/knowledge/share-an-action-page)
- [Anedot — URL parameters](https://help.anedot.com/knowledge/url-parameter)
- RINX: `services/targeting-api/anedot_webhook.py`, `infra/FUTURE-ARCHITECTURE.md` §2, Task 12 paywall spec