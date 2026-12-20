# Phase 4 — Second-Pass Audit (Verification Report)

**Date:** 2026-12-21
**Scope:** `T4-01` … `T4-04` against `TASKS.md` / `PLAN.md`,
`INVARIANTS_AND_RULES.md`, `MODULES_AND_CONTRACTS.md`, `DECISION_STATUS_MATRIX.md`.
Audit + remediation complete.

## 1. Baseline (observed)

`npm run typecheck` PASS; `npm test` PASS (29 files, 70 tests).

## 2. Per-task verdicts

| Task | Verdict | Notes |
| --- | --- | --- |
| T4-01 Visibility & importance tiers | **Complete** | `getWitnessedBy` delegates to `filterEventsForObserver`; pipeline derives visibility/importance per tool. |
| T4-02 Sleep, tiered memory, retrieval | **Complete** | `sleepPlayer()` summarizes witnessed events, validates citations, commits banks before archiving, retains Significant+, advances to wake time, all-asleep fast-forward. |
| T4-03 Validated extraction & relationship history | **Complete** | `recordRelationshipChange()` validates citations, writes tracker + persistence; `relationship_history` SQLite table added. |
| T4-04 Autosaves, branching, quick snapshots | **Complete** | `SerializedWorldState` round-trip with `serializeState()`/`restoreState()`; quick snapshots before user input; Save/Load UI; full state stored in save slots. |

## 3. Findings & Remediation

### P4-A — Sleep/memory/extraction primitives wired into play (Medium → Fixed)

- **Fix:** `app-controller.ts` `sleepPlayer()` summarizes witnessed events, validates citations via `validateExtractedFacts`, commits memory banks before archiving, retains Significant+ events, advances clock to wake time, and fast-forwards when all NPCs are asleep. `forceWake()` and `searchMemories()` added.
- **Verification:** New test `sleepPlayer creates banks + archives, keeps significant events` in `app.test.ts`.

### P4-B — Save/load round-trips world state (Medium → Fixed)

- **Fix:** `SerializedWorldState` interface captures clock, PRNG, events, archived seqs, trackers, locations, world graph (with arrivals), schedules, appointments, feed, memory banks, relationship history. `serializeState()`/`restoreState()` methods in `app-controller.ts`. Save slots extended with `stateJson` column; `createBranch`/`createQuickSnapshot` accept full state. `loadGame` parses state JSON and restores. Quick snapshots taken before every user input. Save/Load buttons in diagnostics panel.
- **Verification:** New test `round-trips a saved world state and creates quick snapshot branches` in `app.test.ts`.

### P4-C — Visibility logic unified, importance retained (Medium → Fixed)

- **Fix:** `EventLog.getWitnessedBy` delegates to `filterEventsForObserver`. `archive()`/`isArchived()`/`getUnarchived()`/`getArchivedSeqs()`/`restore()` added with archived-seq tracking. `mustRetainEvent` applied during archival (Significant+ events never archived). Pipeline derives `importance` per tool.
- **Verification:** New test `archives ordinary events but always retains significant+ ones` in `state.test.ts`.

### P4-D — Relationship history persisted (Low → Fixed)

- **Fix:** `relationship_history` SQLite table added to `sqlite-store.ts`. `saveRelationshipHistory()`/`loadRelationshipHistory()` methods. `recordRelationshipChange()` in `app-controller.ts` validates citations, updates tracker, writes to persistence.
- **Verification:** New test `rejects a relationship change with a fabricated citation and accepts a real one` in `app.test.ts`; persistence test for relationship history round-trip.

## 4. Post-fix verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm test` | PASS (74 tests, +4 new) |
| `npm run build --workspace=@rpg-sim/app` | PASS |

## 5. Conclusion

All four findings (P4-A through P4-D) have been fixed. Phase 4 is now complete.
