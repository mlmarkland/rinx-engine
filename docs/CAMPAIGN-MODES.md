# RINX PAC — Campaign modes (ontological layer)

| Field | Value |
|-------|-------|
| **Updated** | 2026-06-12 (Part 2 — map ontology locked) |
| **Horizon** | Campaign 1 → **2028 primaries** (not 2026) |
| **2026 general** | Limited RINX involvement |

---

## Timeline (principal)

| Milestone | Approx. horizon from mid-2026 |
|-----------|-------------------------------|
| **Campaign 1 active** | Now → ~18 months (runway before 2028 primary voting begins) |
| **2028 primary season** | ~18–26 months out; voting complete ~24–26 months |
| **Campaign 2 flip** | After 2028 primaries complete — elect REPs, defeat DEMs in general |
| **2026 general** | Peripheral; do not optimize product or infra for it |

**Expectation:** By Campaign 2, wiring is complete enough that the flip is operational (“Campaign 2”) and a cloud agent swarm swaps the **ontological layer** — not a multi-month eng rebuild.

---

## Two campaigns, one machine

| | **Campaign 1** (now) | **Campaign 2** (post-2028 primaries) |
|--|------------------------|--------------------------------------|
| **Objective** | Primary RINOs — insufficiently nationalist/conservative GOP incumbents | General election — elect REPs, defeat DEMs (primary winners irrelevant) |
| **WHO** | Most Wanted, strike list, RINO framing | Battleground CDs, ally vs adversary |
| **AMMO** | ARM segments tuned for primary fights | Re-weighted presets / features (persuasion, turnout) |
| **Map** | Strike targets + crowd ARM overlay on engaged CDs | Full-surface map; competitive-seat semantics |
| **Copy / FEC** | Primary-only independent expenditure framing | General-election framing (still no coordination) |
| **Rhetoric bounds** | L2–L5 on named opponents (2026 calibrate → 2028 escalate; see militancy spec) | Re-bundle via `campaignMode`; L6 block invariant |

Same stack: Aurora, API, Studio, Battle Map, event plane, HITL. **Different ontology** — vocabulary, weights, target lists, map legends, methodology copy.

---

## Ontological layer (swappable — do not hardcode)

Keep Campaign 1 vs 2 differences in **config + events**, not scattered UI strings:

| Asset | Campaign 1 | Campaign 2 (future) |
|-------|------------|---------------------|
| `top25rinos.json` / target lists | RINO incumbents | TBD — general-election targets |
| `data/district-targeting.json` | Candidate → CD map | Updated bindings |
| Cluster presets / weights | Primary fighter, GOP loyalty | General-election presets |
| `llms.txt` / methodology | Primary mobilization | General-election mobilization |
| `infra/LATEST-STATUS.json` or SM secret | `campaignMode: "primary-2028"` | `campaignMode: "general-2028"` |
| Map styling rules | See § Battle Map visual model | Base PVI red/blue unchanged; overlay semantics swap |
| Studio / donor copy | Loaded from mode config | Agent-swapped bundle |

**Campaign 2 activation (target state):** Principal says “Campaign 2” → orchestrator updates mode flag → agent swarm regenerates/validates config surfaces, copy, and weights → staff HITL on sensitive publishes (PR-16 gate remains).

Manual eng work at flip time should be **minimal** — 24+ months of AI/automation runway.

---

## Battle Map visual model (principal decisions)

### A) Sparse overlay on full canvas — **binding**

- **Every CD** is always on the map (CD118 + PVI base tint).
- **Segment overlays** appear **only** on CDs that received donor, PAC, or (future) AI segment input.
- ~90% of seats (lean++ R/D) stay base PVI with no overlay — by design.

PR-16 commits this model for public map; no per-seat ARM required nationally.

### B) National heatmap — **future PR**

- Aggregated activity **per CD** across donors/PAC/AI is a **new data product**, not PR-16.
- Battle Map gets a **user toggle** (alongside Toss-ups / Forecast / Segments) when shipped.
- Until then: committed sparse overlay + personal SHOW ON MAP only.

### C) Color semantics — **binding**

| Layer | Color | Campaign 1 | Campaign 2 | Notes |
|-------|-------|------------|------------|-------|
| **Base fill** | PVI red/blue | ✓ | ✓ | Unchanged both campaigns |
| **Personal strike list** | **Yellow** (`#fbbf24` today) | ✓ | ✓ | Personally additive; persists per donor; independent of crowd overlay |
| **Battle cards / seat damage** | **Green** (generally) | ✓ | Static OK | “Damage from weak RINO decisions” — mostly unrelated feature |
| **Segment faction** | **Red** = incumbents | ✓ | — | Primary overlay axis |
| **Segment faction** | **Burnt orange** = challengers | ✓ | — | Primary overlay axis |
| **ARM hit rating** | HOT / WARM / COLD badges | ✓ | — | **Keep as-is** — different kind from Red v Orange; not confusing |

**Campaign 2 segment styling:** Binary **RED v BLUE** with **hue intensity** scaled by user/staff/AI actions (270toWin-style polling maps). PVI choropleth remains underneath.

**Remove:** purple segment hatch (`#a855f7`) for Campaign 1 public/personal segment borders.

### D) Crowd overlay merge — **target architecture**

- Donor + PAC + (future) AI ARM signals **merge over time** into an optimal per-CD overlay — **reflexive feedback loop**.
- End state: staff commit per job becomes **unnecessary** for normal operation; staff HITL shifts to **anti-vandal / opposition abuse** gate (especially Campaign 2).
- **PR-16 v1:** commit API + `map-state` + audit trail + schema hook for merged overlay state.
- **PR-16.5 / event plane:** rolling merge algorithm; staff anomaly veto only.

### E) Non-NC states — **binding**

- **No demo/sim ARM** for states awaiting ingest — leave non-NC CDs without voter segments until real data lands.
- **Do not remove:** strike list (yellow), battle cards (green), PVI base, seat-risk/simulator — these are orthogonal data layers.

### F) Primary results & staged mode flip — **2028 automated**

- Real-time election results wired before 2028; primary winners propagate automatically.
- **Staged geography:** states that finish primaries bake in outcomes while others remain Campaign 1 ontology — weeks/months of overlap.
- After **last** 2028 state primary → map flips to **Campaign 2 exclusively**.
- **RINOs who survive primaries** become general-election allies (PAC may still ignore them except tight chamber-control races).

### G) State legislature maps — **post-CD feature complete**

- ~3,700 GOP-held state house/senate seats for Campaign 1 2028.
- **State flipbook mode:** one state at a time (mobile + desktop UX); not all 50 on one canvas.
- AK/HI low priority on federal map; add with flipbook work. AK/HI offset for Campaign 1 federal relevance.

### H) Missing federal CDs — **PR-16 fix (root cause)**

`data/cd118.geojson` has **425** features; **ND, SD, WY, ID, AK** have **zero** geometries (PVI rows exist). Not a filter bug — missing GeoJSON features. **PR-16 includes** adding at-large CD polygons for ND, SD, WY, ID. AK deferred; HI present (2 CDs) but excluded from continental view by design for now.

---

## Battle Map vs campaign mode (engineering)

**PR-16 (now):** Full CD118 canvas; sparse committed overlay on input CDs; Studio HITL. Palette update to Red/Burnt Orange can land in same release or fast follow.

**Campaign 2 map:** Same geometry and PVI base; overlay semantics + target lists swap via ontological layer. National heatmap toggle (B) expected live on runway before flip.

**Voter data today:** Aurora ARM is **NC-only** live; national map uses demo/fallback for non-NC strike districts until state ingest expands. Acceptable during Campaign 1 runway.

---

## What we build now (Campaign 1)

1. **PR-16** — Studio ARM review → public map commit (trust loop)
2. **State ingest expansion** — parallel to calendar, not blocking PR-16
3. **Event plane + mode flag** — early hook so Campaign 2 is a switch, not a fork
4. **Avoid** — 2026-general-specific product; nocoDB campaign router until plane B spec exists

---

## References

- `docs/PR-16-studio-hitl.md` — map commit gate
- `infra/FUTURE-ARCHITECTURE.md` — event plane, agent swarm
- `docs/ROADMAP-REEVAL-2026-06-12.md` — velocity-aware priorities