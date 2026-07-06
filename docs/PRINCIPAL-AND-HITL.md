# Principal and HITL authority (Markland Corporate + RINX PAC)

**Updated:** 2026-06-18  
**FEC:** RINX PAC · C00950824  
**Corporate mirror:** `C:\dev\markland-makato-harness\docs\handoff\CORPORATE-AWS-MIGRATION-PLAN.md` → **Principal and HITL authority**

Bidirectional canonical pair: **this file** (RINX PAC + CoG activation detail) ↔ **corporate migration plan** (org-wide AWS migration + full-CoG scope).

---

## Principal

The human (or succession) with authority to approve irreversible actions: cutover, blue decommission, gate waivers, FEC/legal/banking owner actions, and escalation. Agents and swarms propose; **Principal HITL** decides.

| Scope | Who is Principal |
|-------|------------------|
| **Default (all verticals)** | **Montgomery Markland** — RINX PAC, Makato harness, Malibu Road, and Markland Corporate AWS (org, migration, billing) |
| **RINX PAC only — partial CoG** | If Montgomery Markland is **deceased or incapacitated** *and* **RINX PAC Continuity of Government (CoG)** is **active** (`continuityMode: active` per `infra/LATEST-STATUS.json`, `ops/cog/state.json`, API `/v1/internal/cog/*`), **CoG delegate(s)** succeed to Principal for **RINX PAC only** — www/API/ops, Cloudflare, RINX AWS satellite, PAC ops HITL. Holder pool: Secrets Manager `rinx/cog-registry` (never in git). Activation: `infra/COG-RUNBOOK.md`. Makato and Malibu remain at last Principal directive until corporate-wide CoG or restored capacity |
| **All corporate verticals — full CoG** | If CoG is **active across all Markland Corporate verticals** (not RINX-only), **CoG delegate(s)** hold Principal authority and **HITL across all verticals** — Makato, Malibu, RINX PAC, and corporate AWS — until standing authority is restored or redefined |

---

## CoG delegate (RINX)

RINX uses **dynamic elastic** holders, not a single named successor in git. During partial CoG, **CoG delegate** means the **minimum sufficient human set** from `rinx/cog-registry` that satisfies the relevant gate in `infra/cog-gate-catalog.json` (e.g. `aws_root`, `cf_account_owner`, `staff_key_rotate` for AWS satellite cutover).

| Signal | Meaning |
|--------|---------|
| `continuityMode: standby` | Montgomery Markland is Principal (default) |
| `continuityMode: active` | RINX partial CoG — holders may grant RINX-scoped HITL per gate |
| Corporate full-CoG declared | Principal extends to all verticals (corporate handoff + holder attestation) |

**Swarm / Grok:** Machine plane runs under `infra/SWARM-ORCHESTRATOR-CONTRACT.md`. Swarm **never** impersonates Principal, FEC treasurer, Anedot owner, or AWS root. Humans satisfy KYC gates; holders grant HITL.

---

## First principles (unchanged)

- No cutover, blue kill, destructive delete, or owner-credential action without Principal HITL.
- CoG changes **who** may grant HITL, not **whether** HITL is required.
- **Partial RINX CoG does not** automatically extend holder authority to Malibu or Makato.
- **Full corporate CoG does** extend CoG delegate HITL to all verticals.

---

## RINX session reads (order)

1. This file — if Principal / HITL / CoG scope is in question
2. `infra/COG-RUNBOOK.md` — if `continuityMode: active` or principal unreachable 72h+
3. `docs/superpowers/specs/2026-06-16-violence-continuity-cog-design.md` — COG architecture
4. Corporate AWS migration (if satellite move in scope): `C:\dev\markland-makato-harness\docs\handoff\CORPORATE-AWS-MIGRATION-PLAN.md`

---

## Corporate AWS satellite (Phase 3)

RINX Grok executes RINX AWS migration to `rinx-pac-aws` (`234617061633`) per corporate handoff **after** Malibu Phase 2. Cutover and blue kill require **Principal HITL** under the table above — Montgomery Markland by default; CoG holder(s) with `aws_root` / `infra_ops` capability when RINX partial CoG is active; any vertical when corporate full CoG is active.