# Violence continuity + dynamic elastic COG/KYC

**Date:** 2026-06-16  
**Status:** Shipped — API `/v1/internal/cog/*`, runbook, swarm contract, Merkle trace (2026-06-16)  
**Horizon:** 2028–2030 primary cycle; machine plane must survive actual violence on principal  
**FEC:** RINX PAC · C00950824

---

## 1. Problem

RINX political opponents may escalate to **actual violence** (L12+). Rhetoric, lawfare, and deplatforming are **out of scope** for this design — not modeled, not hardened.

The principal is **not concerned by** adversary violence; the requirement is **infrastructure survival**: full stack continuity when the principal is unreachable, with **dynamic elastic** human resolution for KYC/COG gates that machines and agent swarms cannot cross.

---

## 2. Goals

| ID | Goal |
|----|------|
| G1 | **72h+ full stack** without principal: www, API, ops Studio commit path, ingest, deploy |
| G2 | **Swarm orchestrator (xAI/Grok)** operates machine plane; routes KYC gates to minimum sufficient humans |
| G3 | **Hardline fallback** when swarm/API orchestrator unavailable: API resolver + cloud-anchored tamper-evident trace |
| G4 | **Dynamic elastic COG** — no fixed single successor; runtime minimum human set per gate |
| G5 | **Latent holders** — some registry entries `rinxAware: false`; alerted gate-specifically if needed |
| G6 | Machine plane **does not pause** for KYC unless a specific gate blocks a specific action |

---

## 3. Non-goals

- Hardening against press, FEC complaints, lawsuits, deplatforming, payment processor choke
- Principal personal security detail or physical relocation playbook (separate document if needed)
- Full blockchain smart-contract COG (rejected — overkill)
- Naming successors in git — **shape only**; holder identities live in vault/SM offline

---

## 4. Architecture

```
VIOLENCE / principal unreachable
              │
   CONTINUITY_MODE (machine plane autonomous)
              │
     ┌────────┴────────┐
     │  KYC gate fires │
     └────────┬────────┘
              │
   ┌──────────┴──────────┐
   │ PRIMARY             │ HARDLINE FALLBACK
   │ Swarm orchestrator  │ API cog resolver
   │ (xAI/Grok)          │ + S3/Merkle trace dispatch
   └──────────┬──────────┘
              │
   minimum_sufficient_humans(gate)
              │
   ┌──────────┴──────────┐
   │ aware staff         │ latent holders
   │ (rinxAware: true)   │ (rinxAware: false)
   └─────────────────────┘
              │
   scoped alert → human attest → TTL revoke
```

### 4.1 Two planes

| Plane | Operated by | Survives violence on principal |
|-------|-------------|-------------------------------|
| **Machine** | Swarm + automation (ECS, Aurora, CF Pages, ingest, overlay commit) | Yes — 72h+ default |
| **Human KYC** | Minimum sufficient holders per gate | Elastic — activated gate-by-gate |

**Firewall:** Swarm and API **never** impersonate FEC treasurer, Anedot account owner, AWS root, or sign legal filings.

---

## 5. Continuity matrix (72h)

| Capability | Without principal | Swarm | Human KYC only |
|------------|-------------------|-------|----------------|
| `www.rinx.win` | ✓ | monitor/redeploy | — |
| Donor `POST /v1/cluster/run` | ✓ | restart/scale | — |
| `ops.rinx.win` ARM Review commit | ✓ break-glass staff key | queue triage | — |
| Public map overlay publish | ✓ | auto-commit per policy* | — |
| NC ingest S3→Aurora | ✓ | trigger | — |
| API ECR→ECS deploy | ✓ | CodeBuild + force deploy | — |
| www/ops CF deploy | ✓ | token from SM | — |
| FEC filing / treasurer signature | ✗ | emit gate | ✓ |
| Anedot payout / processor KYC | ✗ | emit gate | ✓ |
| AWS root / billing owner | ✗ | emit gate | ✓ |
| Cloudflare account legal owner | ✗ | emit gate | ✓ |
| Law enforcement liaison | ✗ | emit gate | ✓ |

\*Auto-commit: existing HITL rules only; no new overlay policy without principal or explicit COG policy amendment in vault.

---

## 6. KYC gate catalog (v0 shape)

Gates are **discrete** — not one “succession event.”

| Gate ID | Trigger | Non-delegable to swarm |
|---------|---------|------------------------|
| `fec_treasurer_sign` | Filing, amendment, signatory action | Yes |
| `anedot_owner` | Payout, account change, webhook secret with processor | Yes |
| `aws_root` | Root login, billing closure, account transfer | Yes |
| `cf_account_owner` | Domain/account legal transfer | Yes |
| `banking_pac` | Depository, wire, KYC refresh | Yes |
| `legal_le` | Law enforcement, subpoena, physical incident | Yes |
| `staff_key_rotate` | Break-glass rotation beyond pre-authorized TTL | Partial — swarm may rotate within IAM scope if pre-authorized |

Catalog versioned in repo as **schema**; holder bindings **not** in repo.

---

## 7. Holder registry (offline)

Stored in Secrets Manager + staff vault. Entry shape:

```json
{
  "holderId": "H-<opaque>",
  "capabilities": ["fec_counsel", "aws_billing"],
  "rinxAware": false,
  "alertChannels": ["encrypted_email", "sms"],
  "alertTemplate": "continuity_gate_{gate_type}",
  "priority": 2,
  "ttlHours": 48,
  "wideningRank": 1
}
```

### 7.1 Latent holders

- `rinxAware: false` — may not know RINX exists
- Alert uses **machine-plane continuity** framing: independent expenditure infrastructure, specific action — no strike/console vocabulary
- Included in minimum sufficient set when capability match requires it and aware staff unavailable

### 7.2 Dynamic elastic resolution

**Not** static Montgomery → Person B.

Algorithm (swarm and hardline share one policy file):

1. Input: `gate_type`, `continuity_mode`, `attempt_id`
2. Select smallest holder set covering required capabilities for gate
3. Prefer `rinxAware: true` when equally capable
4. Alert; wait `ack_timeout`
5. On refuse/timeout → **widen** pool by `wideningRank` (not full COG flip)
6. Issue scoped TTL delegation where IAM permits
7. Revoke on satisfaction or TTL expiry
8. Emit events (§9)

---

## 8. Resolver paths

### 8.1 Primary — swarm orchestrator (xAI/Grok)

- Reads: `LATEST-STATUS`, `CONTEXT-PORT`, COG runbook, gate catalog, holder registry (SM)
- Operates machine plane via `rinx-swarm-orchestrator` IAM role
- On KYC gate: run minimum-sufficient algorithm; page humans; halt only the blocked action
- Never cross KYC firewall (§4.1)

### 8.2 Hardline fallback A — API resolver

- Module in `targeting-api`: internal route `POST /v1/internal/cog/resolve`
- Auth: staff API key + `X-RINX-Continuity-Mode: active` + optional HMAC
- Returns same policy output as swarm: holder IDs, alert templates, TTL
- CloudTrail + `staff_ops` audit row per resolution

### 8.3 Hardline fallback B — cloud-anchored trace

- Principal (or pre-delegated process) publishes **signed Merkle attestations** of holder capability hashes to S3 Object Lock bucket
- Optional minimal on-chain anchor of Merkle root (timestamp proof only — no PII on chain)
- On `CONTINUITY_MODE` if swarm **and** API resolver unreachable: Lambda/worker walks trace → dispatches alerts per policy
- Public verify endpoint (optional): hash-only integrity check

**Binding:** Swarm primary; **both** A and B as hardline — A for live dispatch when API up; B when API/swarm dead.

---

## 9. Events

| Event | Emitter |
|-------|---------|
| `continuity_mode_active` | API / swarm / dead-man trigger |
| `cog_gate_fired` | gate detection |
| `cog_holder_alerted` | resolver |
| `cog_gate_satisfied` | human attest |
| `cog_escalation_widen` | timeout/refuse |
| `cog_kyc_blocked_action` | specific action paused |

Future: EventBridge bus per `FUTURE-ARCHITECTURE.md`.

---

## 10. Continuity mode trigger

| Trigger | Source |
|---------|--------|
| Manual | Successor or aware staff declares via authenticated channel |
| Dead-man | Principal heartbeat miss × N (interval in vault) |
| Violence signal | Manual only — no automated inference from news/social |

**Below actual violence:** no mode change (principal directive).

On activate:

1. `LATEST-STATUS.json` → `continuityMode: "active"`
2. Break-glass staff keys TTL-unlocked (pre-authorized in SM)
3. S3 `ops/architecture/COG-RUNBOOK.md` canonical bootstrap
4. Swarm assumes orchestration; resolver paths armed
5. No required public announcement

---

## 11. Swarm IAM (`rinx-swarm-orchestrator`)

Scoped role (no root):

- ECS: describe, update-service force deploy on `rinx-staging-targeting-api`
- ECR: pull (deploy via CodeBuild preferred)
- RDS Data API: `staff_ops` read/write for jobs/overlay (not voter PII bulk export)
- Secrets Manager: read list — `staff-api-key`, CF deploy token, cog registry, break-glass keys
- S3: ops architecture prefix, ingest triggers
- **Deny:** IAM user creation, root, FEC-facing external APIs

---

## 12. Implementation phases

| Phase | When | Deliverable |
|-------|------|-------------|
| **P0** | 2026 | `infra/COG-RUNBOOK.md` + gate catalog schema + `continuityMode` in LATEST-STATUS + dead-man spec |
| **P1** | 2026–2027 | API cog resolver stub + events + break-glass staff key TTL |
| **P2** | 2027 | S3 Merkle trace publish/verify + Lambda hardline dispatch |
| **P3** | 2027–2028 | `rinx-swarm-orchestrator` IAM + Grok orchestration contract |
| **P4** | 2028 | Holder pool populated offline; continuity drill |

**Parallel:** Does not block PR-1A-2c, PR-17, or 1A rhetoric calibration.

---

## 13. Offline principal actions (not in git)

1. Populate holder registry (aware + latent) in vault/SM  
2. Set heartbeat interval + dead-man N  
3. Publish initial Merkle attestation chain  
4. Pre-authorize break-glass staff commit window  
5. Conduct tabletop: principal unreachable 72h — swarm + resolver drill  

---

## 14. References

- Live stack: `infra/ARCHITECTURE-AND-OPS.md`
- Future event plane: `infra/FUTURE-ARCHITECTURE.md`
- Rhetoric bounds (separate concern): `docs/superpowers/specs/2026-06-15-operator-militancy-calibration.md`
- Campaign horizon: `docs/CAMPAIGN-MODES.md`
- Secrets rotation: `docs/PR-22-infra-hardening.md` PR-22d

---

## 15. Approval record

- **2026-06-16:** Brainstorming confirmed — full stack C, dynamic elastic COG, swarm primary, API + Merkle hardline, latent minimum humans.
- **2026-06-16:** Shipped — `cog_resolver.py`, `cog_trace.py`, `infra/COG-RUNBOOK.md`, `infra/SWARM-ORCHESTRATOR-CONTRACT.md`, `scripts/cog-*.mjs`, `scripts/continuity-smoke.mjs`.