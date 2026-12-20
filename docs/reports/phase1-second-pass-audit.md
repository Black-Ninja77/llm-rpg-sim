# Phase 1 — Second-Pass Audit (Verification Report)

**Date:** 2026-12-20
**Scope:** Phase 1 (`T1-01` … `T1-06`) of `TASKS.md` / `PLAN.md`, audited against
`AGENTS.md`, `WORKFLOW.md`, `INVARIANTS_AND_RULES.md`, `MODULES_AND_CONTRACTS.md`,
`DECISION_STATUS_MATRIX.md`, and `docs/design/ORIGINAL_DESIGN_DOC.md`.
This is an **audit only** — no implementation changes were made. The first-pass
implementation is treated as the subject under review.

---

## 1. Baseline verification (observed)

| Command | Result |
| --- | --- |
| `npm run typecheck` | PASS — all 6 workspaces, 0 errors |
| `npm test` | PASS — 26 files, 56 tests |
| `git status --short` | `docs/design/ORIGINAL_DESIGN_DOC.md` is **unmodified**; first-pass Phase 5/6 edits are still uncommitted |

Build health is good. Passing tests confirm the *tested* paths only; the findings
below come from reading the acceptance criteria and probing untested paths.

## 2. Per-task verdicts

| Task | Verdict | Notes |
| --- | --- | --- |
| T1-01 Seeded PRNG & Clock | **Pass** | Deterministic mulberry32, serializable state, pause/speed/format all correct and tested. |
| T1-02 World Graph | **Pass with findings** | Graph, one-way edges, population schedule, locks/keys, no-rewind arrival all present. See P1-H, P1-J. |
| T1-03 Event Log & Trackers | **Pass with findings** | Monotonic seq, tx/witness metadata, atomic version-checked transfer present. See P1-D, P1-F. |
| T1-04 Tools & Transactions | **Partial** | Idempotency + rejection recording work, but only for committed proposals; contract and execution model gaps. See P1-C, P1-E, P1-F, P1-K. |
| T1-05 SQLite persistence | **Partial** | Round-trip works for the happy path; FTS5 schema and retrieval filtering have real defects. See P1-A, P1-B, P1-G. |
| T1-06 Mock LLM & integration | **Partial** | Deterministic mock + integration test exist, but the integration test never runs a full zero-LLM scheduled day. See P1-I. |

---

## 3. Findings

Severity: **Medium** = real correctness/acceptance gap that should be fixed before
the phase is trusted; **Low** = latent risk, contract drift, or missing coverage.

> **Remediation update (2026-12-20):** All four Medium findings (**P1-A … P1-D**)
> have been fixed with regression tests. See section 3.1. Low findings remain
> open and tracked.

### P1-A — FTS5 external-content table declares a column the content table lacks (Medium)

- **Where:** `packages/persistence/src/sqlite-store.ts:57-63` (`events_fts`), `:140-145` (`appendEvent`).
- **Detail:** `events_fts` is created with `content='events'` and columns
  `summary, location_id, participants_text`, but the `events` table has no
  `participants_text` column (participants are stored as `participants_json`).
  FTS5 MATCH happens to work because the index stores the inserted tokens, but any
  operation that reads column values back from the content table fails.
- **Evidence (probe):** `SELECT snippet(events_fts, 2, '[', ']', '...', 10) ...`
  throws `SQL logic error`. `snippet()`/`highlight()` on that column, an FTS
  `rebuild`, or any DELETE/UPDATE sync path is broken.
- **Recommendation:** Add `participants_text TEXT NOT NULL` to `events` and populate
  it on append (keeping `participants_json` for structured reads), or switch to a
  contentless FTS table with explicit delete handling, or add sync triggers.

### P1-B — Witness/location filters are applied *after* SQL LIMIT (Medium)

- **Where:** `sqlite-store.ts:155-181` (`searchEvents`).
- **Detail:** The FTS query runs `ORDER BY e.seq DESC LIMIT ?` first and only then
  filters by `witnessId` / `locationId` in JavaScript. If the most recent N matches
  are not witnessed by the target, older witnessed matches are silently dropped.
- **Evidence (probe):** With 4 matching events (oldest one witnessed by `bob`, the
    3 newer ones not), `searchEvents('espresso', { witnessId: 'bob', limit: 3 })`
    returned **0** results instead of the 1 matching witnessed event.
- **Impact:** Directly affects Phase 4 memory retrieval — a character can fail to
    recall an important old event simply because recent noise matched the query.
- **Recommendation:** Push the witness/location predicates into SQL before LIMIT
    (e.g., a `event_witnesses(event_seq, character_id)` join table or a JSON-based
    predicate), then apply LIMIT.

### P1-C — Idempotency key is recorded only on successful commit (Medium)

- **Where:** `packages/sim-core/src/transactions/pipeline.ts:46-51, 160`.
- **Detail:** `seenKeys.add()` happens only at the end of a successful commit. A
    proposal rejected by validation does not claim its key, so the same key can be
    reused later — with different arguments and a different `txId` — and commit.
- **Evidence (probe):** Rejected locked `move` with key `reuse-me`; after unlocking,
    a second `move` with the *same key* returned `committed`.
- **Acceptance impact:** `T1-04` requires "duplicate idempotency keys are no-ops."
    The shipped test only covers duplicates of a *committed* proposal.
- **Recommendation:** Claim the key on first receipt (store `key → outcome`), return
    the recorded outcome for any repeat, and persist the dedup map with the save so
    a restore/branch cannot replay a previously executed proposal.

### P1-D — Secret events are invisible even to their own participant (Medium)

- **Where:** `packages/sim-core/src/state/event-log.ts:48-54` (`getWitnessedBy`) and
    `packages/sim-core/src/perception/visibility-filter.ts:10-15`.
- **Detail:** Both filters exclude `visibility === 'secret'` for *everyone*,
    including the character that performed the secret action. Think blocks must be
    strictly private (invariant 3), but a character's own secret/promise should
    remain in its own knowledge (the design stores extracted secrets in tracker
    fields and requires source-event citations in T4-03).
- **Evidence (probe):** An event with `participants: ['alice']`,
    `witnesses: ['alice']`, `visibility: 'secret'` yielded `getWitnessedBy('alice')`
    length **0**.
- **Recommendation:** Exclude secret events from *non-participants* only; let a
    participant see its own secret events. Keep think blocks separate and never
    logged as witnessed events (that invariant is already respected).

### 3.1 Remediation of the Medium findings (completed)

| Finding | Fix | Regression test |
| --- | --- | --- |
| P1-A | `events.participants_text` column added (with legacy `ALTER TABLE` migration and one-time FTS/ACL backfill); `appendEvent` writes `events`, `events_fts` and ACL rows in one transaction. `snippet(events_fts, 2, …)` no longer errors. | `persistence.test.ts` — FTS snippet check + legacy-schema migration/backfill test |
| P1-B | `event_acl(event_seq, character_id, role)` table; `witnessId`, `personId` and `locationId` predicates now live in the SQL `WHERE` clause **before** `LIMIT`. JS post-filter removed. | `persistence.test.ts` — witnessed match older than the LIMIT window is still returned |
| P1-C | `TurnTransactionPipeline` replaced `seenKeys: Set` with `keyOutcomes: Map`; a key is claimed on first receipt, including rejections, and repeats return `duplicate` with the recorded outcome/reason. | `transactions.test.ts` — rejected proposal with key `one-shot-key` cannot commit after the lock is removed |
| P1-D | `EventLog.getWitnessedBy` and `filterEventsForObserver` now let a participant see its own secret events while still excluding secrets for non-participants and all `system`/think events. | `state.test.ts` and `visibility-filter.test.ts` — author sees own secret; others do not |

**Verification after fixes:** `npm run typecheck` PASS (6 workspaces); `npm test` PASS
(26 files, 59 tests — up from 56). No implementation changes beyond the four
finding areas and their tests.

### P1-E — Tool contract drift and an unextensible pipeline (Low)

- **Where:** `packages/sim-core/src/tools/registry.ts` vs `MODULES_AND_CONTRACTS.md:12-25`.
- **Detail:** The documented `ToolDefinition` has `validate()`, `apply()`,
    `abort()` and `getResourceLocks()`. The implementation is a plain descriptor
    (name/duration/locks/tags/flags) and the 3-phase pipeline is a single
    `if/else` chain in `transactions/pipeline.ts`. Only 9 of the 20 declared tools
    have commit logic (`move`, `give_item`, `take_item`, `knock`,
    `move_within_room`, `do_here`, `change_outfit`, `wake`/`wakeful`/`sleep`).
    `eat`, `bathe`, `use_item`, `interact_object`, `talk`, `make_appointment`,
    `decide_follow`, `end_conversation`, `update_schedule` and `wait` emit a
    generic "performed X" public event with no state mutation or validation.
- **Impact:** The "proposal → validation → commit" phases are not modular; adding
    a tool requires editing the pipeline. Tools that should mutate hard state
    (`eat` consuming an item, `use_item`, `bathe` affecting outfit) currently do
    nothing — which also conflicts with invariant 1 (state changes must go through
    sanctioned tool calls, not prose).
- **Recommendation:** Either implement the documented declarative contract
    (recommended, with an ADR if the signature must change), or record the
    simplified descriptor-based contract in an ADR and add real apply logic for the
    tools that mutate inventory/outfit.

### P1-F — Tracker versions are never propagated by the pipeline (Low)

- **Where:** `transactions/pipeline.ts:92-121`; `state/tracker-store.ts:84-89`.
- **Detail:** `transferItem` supports `expectedFromVersion` / `expectedToVersion`,
    but `ToolProposal` has no version fields and the pipeline never supplies them.
    The `T1-03` acceptance explicitly calls for version-checked atomic transfers;
    `T1-04` marks "tracker versions" as adopted in Phase 1 core.
- **Impact:** Single-threaded JS prevents literal double-spend inside one process,
    but an async proposal computed from a stale snapshot is validated against live
    state without any version guard. The contract is only honoured by direct
    `TrackerStore` callers, not by the sanctioned writer path.
- **Recommendation:** Add optional `expectedFromVersion` / `expectedToVersion` to
    `ToolProposal` and pass them into `transferItem`; reject on mismatch.

### P1-G — No serialized world state / incomplete save round-trip (Low)

- **Where:** `MODULES_AND_CONTRACTS.md:27-38, 92-101` vs actual `SqliteStore`.
- **Detail:** No `SerializedWorldState` type and no `serializeState()` /
    `restoreState()` exist. `saveSlot` stores only clock, PRNG and `lastEventSeq`;
    trackers and events are saved by separate calls, and world-graph state (lock
    changes, arrival queue) and pipeline dedup state are not saved at all.
- **Acceptance note:** `T1-05` says round-trip "preserves clocks, PRNG state,
    trackers, and monotonic event sequence" — this is met only by calling several
    different APIs, not by a single save/load of world state.
- **Recommendation:** Define `SerializedWorldState` (clock, PRNG, event log,
    trackers, world snapshot including arrivals, schedules, appointments, dedup
    keys) and implement `SimulationEngine.serializeState()/restoreState()` plus
    `PersistenceStore.saveSlot/loadSlot` against that type. This is a prerequisite
    for the Phase 4 branching/snapshot work.

### P1-H — `canEnter` ignores `access: 'private'` and population level 0 (Low)

- **Where:** `world/world-graph.ts:102-139`.
- **Detail:** Entry checks connectivity, lock and keys only. `DECISION_STATUS_MATRIX.md`
    marks "Public (pop 1–10, 0 = private) & Private locations" as **DECIDED**, and
    the design doc says some places "drop to 0 and become totally private".
- **Impact:** Depending on the intended meaning, an agent/player can enter a
    location that is `access: 'private'` or whose population is 0 at that hour.
- **Recommendation:** Clarify the intended semantics. If population 0/private
    implies closed access, enforce it in `canEnter` with the documented agent
    alternatives (`knock`/`wait`/other route) and a plain engine message for the
    player. If it only controls ambient-NPC presence (as `NamelessRoster` assumes),
    document that explicitly to avoid a DECIDED-rule drift.

### P1-I — T1-06 integration test does not run a scheduled day (Low)

- **Where:** `tests/phase1-integration.test.ts:17-126`.
- **Detail:** The test performs manual transfers, one explicit Mock LLM call and a
    locked-door check, then persists. It never invokes `ZeroLlmScheduleRunner`, so
    "3 agents execute scheduled moves/actions … for a simulated day" is not
    actually exercised, and there is no assertion of 0 LLM calls during scheduling.
- **Recommendation:** Add a deterministic day-long test that loads
    `fixtures/first-playable-world/` schedules, ticks `ZeroLlmScheduleRunner`,
    asserts the expected moves/actions and `MockLlmClient.getCallCount() === 0`,
    then persists and restores.

### P1-J — Only one pending arrival per character (Low)

- **Where:** `world-graph.ts:164` (`this.arrivals = this.arrivals.filter(a => a.characterId !== characterId)`).
- **Detail:** Scheduling a second trip for a character silently discards its first
    pending arrival.
- **Recommendation:** Keep multiple pending arrivals per character (process in
    departure order) or reject the second trip with an explicit reason.

### P1-K — All committed events are `public` / `importance: normal` (Low)

- **Where:** `transactions/pipeline.ts:147-158`.
- **Detail:** Visibility and importance are hard-coded regardless of tool. Per-tool
    derivation (e.g., `sleep` or `change_outfit` privacy, `give_item` witnesses) is
    deferred to T4-01, which is acceptable for Phase 1 but should be tracked.
- **Recommendation:** Leave as-is for Phase 1; ensure T4-01 replaces these constants
    with the centralized visibility/importance decision.

---

## 4. Design-review checklist (Phase 1 portion)

| Check | Result |
| --- | --- |
| `sim-core` has zero imports from UI/React/Electron/live LLM/persistence | **PASS** — `tests/boundaries.test.ts` checks both package.json deps and source imports |
| All state mutations through sanctioned writers | **PARTIAL** — pipeline covers move/transfer/outfit/status only; see P1-E |
| No hard numeric survival stats / relationship scores | **PASS** — none present |
| Think blocks never witnessed | **PASS** — no think-block type in the event log; visibility filter excludes `system` |
| Clocks never rewind | **PASS** — `max(departure + travel, destClock)` in `scheduleArrival`; tested |
| Atomic item transfers / tracker versions | **PARTIAL** — versions supported at store level but not wired into the pipeline (P1-F) |
| Prompt ordering / inspector / no-LLM / keychain | Not in Phase 1 scope (Phase 2/3/6) |
| Original design doc unmodified | **PASS** |

---

## 5. Conclusion & next step

Phase 1 is **functionally close but not audit-clean**. The exit gate passes
(`typecheck` + 56 tests) and the core determinism, graph/arrival, and transaction
basics are sound. Before treating Phase 1 as fully verified, the Medium findings
**P1-A, P1-B, P1-C and P1-D** should be fixed with regression tests; the Low
findings can be folded into the corresponding Phase 2–4 tasks, except P1-G and
P1-I, which should be resolved in Phase 1/2 because they underpin save/branch and
the zero-LLM milestone.

**Next in this second pass:** Phase 2 audit (`T2-01` … `T2-04`), with particular
attention to schedule fallback/retry, narrator/Do integration, no-LLM mode, and
the First Playable Milestone exit gate.
