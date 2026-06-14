# Agentic FINISH video — prompt template & pipeline notes

**PR:** PR-1A-2c (stub shipped)  
**Status:** Stub only — no external video provider until principal selects one  
**FEC:** RINX PAC · C00950824

---

## 1. Scope

Operator FINISH beat may enqueue a short **Fire For Effect recap** video. Stub stores session in `sessionStorage` (`rinxFinishVideoSession`) and shows a disabled **WATCH RECAP** button until a provider is wired.

**Non-goals (stub):** No ffmpeg, no Runway/Sora/Replicate calls, no hosted video URLs.

---

## 2. Data contract (`enqueueFinishVideo`)

All numbers must come from the ARM job / `buildFinishPayload` — **never hallucinated**.

| Field | Source |
|-------|--------|
| `jobId` | Targeting job response |
| `cdId`, `districts` | Segment `cdId` rollup |
| `voterCount` | `job.summary.totalVoters` or segment sum |
| `segmentCount` | `job.summary.segmentCount` or `segments.length` |
| `hot`, `warm`, `cold` | Segment `hitRating` counts |
| `targets` | Strike list via `getStrikeListCandidates()` |
| `preset` | Job preset |
| `variant` | FINISH A/B variant (`sector_brief`, `shooter_card`, `ie_receipt`) |

---

## 3. Prompt template (provider-agnostic)

Built by `RinxAgencyFinishVideo.buildPromptTemplate(session)`:

```
RINX PAC independent expenditure recap (FEC C00950824).
District focus: {cdId}. Districts: {districts joined}.
Voters in range (API): {voterCount}. Outreach segments (API): {segmentCount}.
Hit mix (API): HOT {hot}, WARM {warm}, COLD {cold}.
Primary targets (API): {target names from API}.
Preset: {preset}.
Do not invent counts. Use only the numbers above.
Tone: operator fire-for-effect briefing, 30–45s, no candidate coordination.
```

---

## 4. Provider wiring (future)

When principal picks a provider:

1. Replace `PIPELINE_VERSION` stub with provider id  
2. Enable **WATCH RECAP** when `status === 'ready'` and `videoUrl` present  
3. Poll or webhook from worker; do not block FINISH panel  
4. Log `finish_video_ready` / `finish_video_play` metrics  

---

## 5. Files

| Path | Role |
|------|------|
| `js/agency-finish-video.js` | `enqueueFinishVideo`, sessionStorage, strip UI |
| `js/agency-finish.js` | Calls enqueue on `show()` |
| `docs/superpowers/specs/2026-06-14-agentic-finish-video-notes.md` | This doc |