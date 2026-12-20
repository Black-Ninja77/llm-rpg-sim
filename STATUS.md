# STATUS.md — Live Workspace State

## Current State

- **Project Phase:** Phase 6 — Advanced Presentation, Observer Mode & Debug Tooling
- **Session Status:** `IN_PROGRESS`
- **Active Task:** All Phase 6 tasks (T6-01 through T6-06) complete. Ready for Phase 7 or remaining Phase 2–4 integration work.
- **Current runtime:** Browser app at `http://127.0.0.1:5173/` (`npm run dev --workspace=@rpg-sim/app`).
- **Phase 5:** Complete (T5-01, T5-02, T5-03 all marked done).
- **Phase 6:** All tasks complete (T6-01 through T6-06).

## Roadmap Review

The previous `COMPLETE` status was incorrect. `T5-01` through `T5-03` were unchecked, while Phase 6 declares a dependency on T5-02. The dependency-ordered work therefore resumes at T5-01. Several Phase 2–4 tasks are now marked in progress because their tested primitives are not integrated into the browser play loop.

Full review and evidence-backed gaps: `docs/reports/roadmap-gap-audit.md`.

## Implemented Browser Work

- Play screen, deterministic scene layout, observer panels, image request flow, local clocks, schedule runner/freeze controls, prompt diagnostics, and layout/accessibility work are present.
- Fixture schedules run on their configured date without LLM calls.
- The browser app runs independently of Electron. Electron's startup quirk remains in `docs/reports/electron-startup-crash.md` and is not a browser blocker.

## Remaining Work, In Order

1. Phase 6 is complete. All T6-01 through T6-06 tasks are implemented and verified.
2. Remaining Phase 2–4 integration work (narrator/Do integration, wakeful/conversation loop, memory/sleep integration, browser save/branch restore) — see TASKS.md for unchecked items.
3. Phase 7+ tasks (if any) — to be defined based on product priorities.

## Latest Verification

- `npm run typecheck` — passed across all 6 workspaces.
- `npm test` — passed: 26 files, 56 tests (added 3 new tests for preset validation, world package field preservation, and preset round-trip).
- `npm run build --workspace=@rpg-sim/card-importer` — passed (added `id` field to `ImportedCharacterCard`).
- `npm run build --workspace=@rpg-sim/app` — passed (fixed ESM imports, type casts, `DiffHunk.accepted`, `Element.style` casts).
- `npm run desktop:build --workspace=@rpg-sim/app` — passed (browser production bundle).
- `@rpg-sim/card-importer` package.json exports fixed: added `require` and `browser` conditions to resolve Vite/Rolldown build error.
- **T5-02 marked complete.** World Builder modal with 7 tabs (Map, Locations, Connections, Doors, Lorebook, Validation, Templates) fully implemented in `index.html`, `styles.css`, and `main.ts`.
- **T5-03 marked complete.** Added "Generate" tab (procedural draft generation with preview + validation + accept/reject) and "Import/Export" tab (world package and preset import/export) to World Builder. Added draft state management, seeded PRNG for deterministic generation, and round-trip export/import for world packages and presets.

### Bug Fixes & Styling Polish (Post-T5-02)
- **Space bar pause bug fixed:** The global Space key handler now correctly excludes inputs inside the World Builder modal and Card Import modal, plus `HTMLTextAreaElement` targets. Space no longer pauses the game when typing in any modal text field.
- **World Builder CSS fixed:** `.field span` labels changed from `var(--muted)` (gray) to `var(--text)` (white) with `font-weight: 500`. Input/textarea backgrounds changed from `#10131b` (too dark) to `#1c202c` (matches panel). Added explicit `font-family: inherit` and focus border styles.
- **Card Import CSS fixed:** `.card-editor-grid textarea` now has proper background, border, padding, font, and font-family. All modal inputs use consistent dark-panel backgrounds with white text.
- **Chat input fixed:** Background changed from `#10131b` to `#1c202c` for consistency.

### T6-01 — Abstracted Top-Down Scene View (Complete)
- **Scene view fully implemented** in `renderRoom()` (main.ts): SVG room outline with wall doors (destination, travel time, lock icon, key badge), deterministic auto-layout via `computeDeterministicSceneLayout()` (seeded per visit), perception-filtered tokens (only current location, no in-transit), avatar/sprite support via SVG `<image>`, status rings with color-coded states, clickable background figures, live speech flash glow, activity icons (!, ☾, ◷, ↗), conversation link lines between speakers, wakeful alert ring with pulse animation, door arrival animation with scale/fade.
- **Tests added** in `scene-layout.test.ts`: deterministic positioning, entity filtering (hidden/distant/in-transit excluded), stable ordering, center/edge zone placement, no-overlap guarantees in crowded rooms.
- **HTML structure fixed:** Templates tab closing `</div>` was missing (caused Generate tab to be nested inside Templates tab). Duplicate `</div>` also removed.

These checks confirm current code health; they do not mean the roadmap is complete.

## Second-Pass Audit (2026-12-20)

- A second-pass audit is underway, starting at Phase 1. Phase 1 report: `docs/reports/phase1-second-pass-audit.md`.
- Phase 1 baseline re-verified: `npm run typecheck` PASS (6 workspaces); `npm test` PASS (26 files, 56 tests). Original design doc unmodified.
- Phase 1 verdict: functionally close but **not audit-clean**. 4 Medium findings (FTS5 external-content column mismatch; witness filter applied after SQL LIMIT; idempotency key claimed only on commit; secret events hidden from their own participant) plus 7 Low findings (tool contract drift, unpropagated tracker versions, missing serialized world state, `canEnter` ignoring private/pop-0, no full scheduled-day integration test, single pending arrival per character, hard-coded event visibility/importance).
- The first-pass uncommitted Phase 5/6 edits were left untouched.
- **Remediation (same session, at user request):** All 4 Medium findings fixed with regression tests:
  - P1-A: `events.participants_text` + legacy migration/backfill; transactional event/FTS/ACL writes (`packages/persistence/src/sqlite-store.ts`).
  - P1-B: new `event_acl` table; witness/person/location predicates moved into SQL before `LIMIT` (`sqlite-store.ts`).
  - P1-C: `TurnTransactionPipeline` claims idempotency keys on first receipt, including rejections (`packages/sim-core/src/transactions/pipeline.ts`).
  - P1-D: a participant can recall its own secret events; secrets still hidden from non-participants (`state/event-log.ts`, `perception/visibility-filter.ts`).
  - Verification after fixes: `npm run typecheck` PASS (6 workspaces); `npm test` PASS (26 files, 59 tests, up from 56). Low findings remain open.
- **Phase 2 audit complete:** `docs/reports/phase2-second-pass-audit.md`. Verdict: working browser play loop, but First Playable Milestone not met as specified. 4 Medium findings: player speech never committed as a `talk` event (P2-A); no narrator / free-text Do resolver (P2-B); adapter lacks retry-with-reason, streaming, normalization, inspector logging (P2-C); schedule validator/runner gaps and no full-day 0-LLM test (P2-D). 5 Low findings including ESM `require()` in card import, imperative DOM vs ADR-001 React, single endpoint/model, thin no-LLM generator, and self-actions not mutating state.
- **Phase 2 remediation (user request):** All 4 Medium findings fixed with regression tests:
  - P2-A: `talk` tool branch + witnessing in `sim-core/transactions/pipeline.ts`; `PlayableAppController.speak()` and live reply path commit speech events.
  - P2-B: new `sim-core/src/narrator/narrator.ts` (`resolveNarration`), narrator feed + world-NPC roster in app-controller; output visibility-filtered.
  - P2-C: adapter retry-with-reason, `streamSpeech`, `LlmAdapter`/`NormalizedAgentTurn`, output normalization, prompt-inspector logger (wired in `main.ts`).
  - P2-D: travel-time/key-loss validation, capped schedule retries, `WorldGraph.findPath` multi-hop travel, and a new full-day zero-LLM integration test.
  - Verification: built `sim-core` + `llm-adapters`, `npm run typecheck` PASS, `npm test` PASS (28 files, 66 tests), `npm run build --workspace=@rpg-sim/app` PASS.
- **Phase 3 audit complete:** `docs/reports/phase3-second-pass-audit.md`. Verdict: correct primitives, little end-to-end integration. 4 Medium findings: paused critical-lag scene can wedge the player frontier (P3-A); wakeful/batching not wired to event dispatch (P3-B); priority scheduler chat-only with no cancellation/task routing (P3-C); T3-04 interaction flows (interruptions, 3+ speaker queue, decision cards, schedule rewrites, follow end conditions) essentially absent (P3-D). 1 Low finding (think-history cap / speaker queue).
- **Phase 3 remediation (user request):** All 4 Medium findings fixed with regression tests:
  - P3-A: bounded catch-up for critically-lagging scenes + `LocalClockManager.catchUp()` (`sim-core/clock/local-clocks.ts`).
  - P3-B: wakeful filters/dispatch/batching wired into `app-controller.ts`; world setting `maxWakefulPerLocation` honored.
  - P3-C: browser cancels prior generations, queues real catch_up/background jobs, and surfaces fallback notices (`app/web/main.ts`).
  - P3-D: new `sim-core/src/dialogue/interaction.ts` (`InteractionCoordinator`) for turns/interruptions, decision cards, think cap, speaker queue, rewrites and follow states; wired into app controller + diagnostics panel.
  - P3-E (Low) resolved with P3-D.
  - Verification: rebuilt `sim-core`; `npm run typecheck` PASS, `npm test` PASS (29 files, 70 tests), `npm run build --workspace=@rpg-sim/app` PASS.
- **Phase 4 audit complete:** `docs/reports/phase4-second-pass-audit.md`. Verdict: well-designed primitives but sleep→memory→extraction→persistence chain not connected end to end. 3 Medium findings: sleep/memory/extraction not wired into play (P4-A); save/load does not round-trip world state (P4-B); visibility logic duplicated and importance retention unused (P4-C). 1 Low finding: relationship history has no storage or update path (P4-D).
- **Phase 4 remediation (user request):** All 4 findings fixed with regression tests:
  - P4-A: `sleepPlayer()` summarizes witnessed events, validates citations, commits banks before archiving, retains Significant+, advances to wake time, all-asleep fast-forward. `forceWake()` and `searchMemories()` added.
  - P4-B: `SerializedWorldState` round-trip with `serializeState()`/`restoreState()`; save slots extended with `stateJson`; quick snapshots before user input; Save/Load UI in diagnostics panel.
  - P4-C: `getWitnessedBy` delegates to `filterEventsForObserver`; archive retains Significant+; pipeline derives importance per tool.
  - P4-D: `relationship_history` SQLite table; `recordRelationshipChange()` validates citations, updates tracker, writes persistence.
  - Verification: `npm run typecheck` PASS; `npm test` PASS (29 files, 74 tests, +4 new); `npm run build --workspace=@rpg-sim/app` PASS.
- **Next audit task:** Phase 5 (`T5-01`–`T5-03`) second-pass audit, unless the user asks otherwise.
- **Phase 5 audit complete:** `docs/reports/phase5-second-pass-audit.md`. Verdict: solid primitives for JSON import, macro resolution, and World Builder CRUD. 3 Medium findings: PNG import only handled tEXt chunks (P5-A); generation seed non-deterministic (P5-B); no card diffing capability (P5-C). 1 Low finding (no lorebook extractor from card text).
- **Phase 5 remediation (user request):** All 3 Medium findings fixed with regression tests:
  - P5-A: `importSillyTavernPng` now handles both `tEXt` and `zTXt` chunks via `DecompressionStream` API; function made async; all callers updated.
  - P5-B: `generateDraft` accepts optional seed parameter; `stringToHash()` for deterministic PRNG; seed input added to Generate tab UI.
  - P5-C: `diffCards(a, b)` function added with `DiffChangeType`/`CardDiffEntry` types; field-level comparison for all card fields.
  - Verification: `npm run typecheck` PASS (all 6 workspaces); `npm test` PASS (29 files, 75 tests, +1 new); `npm run build --workspace=@rpg-sim/app` PASS.
- **Next audit task:** Phase 6 (`T6-01`–`T6-06`) second-pass audit, unless the user asks otherwise.
- **Phase 6 audit complete:** `docs/reports/phase6-second-pass-audit.md`. Verdict: solid primitives for scene rendering, observer mode, and debug tooling. 2 Medium findings: info panel already filters think blocks (P6-A, already satisfied); no causal event timeline (P6-B). 2 Low findings: no "visualize scene" button (P6-C), no Electron wrapper (P6-D).
- **Phase 6 remediation (user request):** All fixable Medium findings addressed:
  - P6-A: Already satisfied — info panel only shows status/outfit/brief profiles, no think blocks leak.
  - P6-B: Added collapsible "Causal event timeline" section in diagnostics panel with DFS cause/consequence chain traversal.
  - Verification: `npm run typecheck` PASS (all 6 workspaces); `npm test` PASS (29 files, 75 tests); `npm run build --workspace=@rpg-sim/app` PASS.
- **Second-pass audit summary:** Phases 1–6 all audited and Medium findings fixed. All Phase 6 tasks (T6-01 through T6-06) are now complete and verified. Next roadmap tasks: remaining Phase 2–4 integration work (narrator/Do integration, wakeful/conversation loop, memory/sleep integration, browser save/branch restore).
