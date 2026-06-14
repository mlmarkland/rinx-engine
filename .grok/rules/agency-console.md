# 1A Agency Console — dual gradient rules (www)

Product frame: **1A Agency Console** on `www.rinx.win`. Spec: `docs/superpowers/specs/2026-06-14-1a-agency-pinball-loop-design.md`. Operator doctrine: `docs/superpowers/specs/2026-06-14-operator-doctrine-design.md`.

## Roles

| Role | Path | FINISH | FIX/EFFECT map toggle |
|------|------|--------|------------------------|
| **operator** | FIND · FIX · FINISH · STACK | On after ARM | On |
| **legacy** | CONTRIBUTE · HOLD ACCOUNTABLE | Hidden (no-op) | Hidden |

Role from self-sort (`agency-sort.js`) or refined-rail first action. Inference stub only — do not auto-assign below 96% confidence.

## Rhetoric bounds (2026 calibrate → 2028–2030 deploy)

Horizon: **2028 primaries through 2030** — scope will exceed 2026. Musk migrant-crime corpus is a **reference point**, not the ceiling.

| Class | Bound |
|-------|-------|
| **Immutable** | FEC IE-only · no coordination · no PII · **L6 block** (violence-adjacent) |
| **2026 weights** | FIND/FINISH A/B — measurement instruments, re-weight before 2028 primary season |
| **Expandable** | L2–L5 on **named primary opponents** as cycle intensifies |
| **Under-index always** | Out-group collective guilt · unverified crime-wave narratives |
| **Legacy path** | L0–L1 institutional — munitions buyer, not operator |

Spec: `docs/superpowers/specs/2026-06-15-operator-militancy-calibration.md`

## Public vocabulary

| Context | Use | Avoid on donor path |
|---------|-----|---------------------|
| Operator | FIND, FIX, FINISH, ARM STRIKE, STACK, EFFECT MAP | Collective guilt, migrant panic framing |
| Legacy supporter | CONTRIBUTE, SUPPORT THE FIGHT, accountability | STRIKE, FINISH, FIRE FOR EFFECT |

## A/B + metrics (PR-1A-2b)

- Finish variants: `sector_brief`, `shooter_card`, `ie_receipt` — operator weights 30/50/20 via `agency-ab.js`
- Track via `RinxAgencyAb.track` / `trackFinish`: `finish_view`, `finish_share`, `finish_save`, `finish_print`, `operator_finish_share` (segment by `rinxRole`)
- Asset version: keep `lazy-bundles.js` `RINX_ASSET_V` in sync with `index.html` `?v=` query strings

## Deploy + verify

```bash
node scripts/test-agency-loop.mjs
node scripts/build-deploy.mjs
node scripts/deploy-cloudflare.mjs --www
node scripts/smoke-www-proxy.mjs
```

Manual: operator → ARM → FINISH → share; legacy modal DEFAULT → no FINISH mount.

## Queue (from LATEST-STATUS)

- **current:** PR-1A-2c agentic video FINISH stub
- **next:** Task 12 paywall audit (spec §7)
- **parallel:** PR-17 donor ingest · PR-16.5 crowd merge (principal)