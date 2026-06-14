# Operator Doctrine Implementation Plan (PR-1A-4)

**Spec:** `docs/superpowers/specs/2026-06-14-operator-doctrine-design.md`

**Status:** Shipped 2026-06-14

## Shipped slices

- [x] PR-1A-4a — `agency-sort.js` modal + refined rails + `rinxRole` persistence
- [x] PR-1A-4b — `agency-copy.js` legacy passive lexicon
- [x] PR-1A-4c — `agency-gates.js` + find-fx/finish/loop gates
- [x] PR-1A-4d — `index.html` sort modal, operator-only sections, operate link
- [x] PR-1A-4e — `agency-legacy.css` gravitas skin A/B
- [x] PR-1A-4f — `llms.txt`, LATEST-STATUS, tests
- [x] PR-1A-4g — deploy bundle + asset `20260614-1a-7`

## Future

- [ ] Replace `predictRole()` stub when 96%+ inference available
- [x] PR-1A-2b finish metrics tuning by role (asset `20260614-1a-9`)
- [ ] PR-1A-2c agentic video FINISH stub
- [ ] Playwright smoke for sort modal DEFAULT → CONTRIBUTE (`scripts/smoke-agency-loop.mjs`)
- [ ] Optional `agency-metrics.js` batch flush to `/api/v1/public/events`