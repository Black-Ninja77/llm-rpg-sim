# Roadmap Gap Audit

Reviewed `PLAN.md`, `TASKS.md`, `STATUS.md`, `WORKFLOW.md`, `README.md`, all architecture documents, the original design document, package source, tests, and current browser UI.

## Correct Project State

The repository is **not feature complete**. Phase 5 is unfinished: T5-01 is in progress and T5-02/T5-03 are pending. Phase 6 tasks depend on T5-02. Phase 6 UI code exists, but final dependency-ordered acceptance cannot be claimed yet. `README.md` referred to a nonexistent `T6-07`; Phase 6 ends at T6-06 (the README range is now corrected).

## Ordered Work Still Required

### Phase 2 — Play loop integration

- The app is implemented as imperative DOM/TypeScript, not the React UI specified in ADR-001, `PLAN.md`, and package READMEs.
- Free-text Do currently records a generic `do_here` attempt; there is no narrator resolution flow, output review, or validated tool proposal pipeline for narrator results.
- The no-LLM reply generator is generic and the browser Say path writes dialogue to the feed without the core event/witness pipeline.
- Browser settings expose one endpoint/model rather than the documented task-to-endpoint assignment matrix.

### Phase 3 — Autonomous simulation

- Wakeful batching/filter classes exist but are not connected to scheduled agents or event dispatch in the browser controller.
- The browser scheduler now runs fixture daily schedules, but schedule validation/rewrite, blocked schedule decisions, appointments interacting with schedules, and weekly schedule generation are not integrated.
- Conversation coordination is limited to cooldown/speaker selection primitives. Group dialogue, interruption handling, drafts, item-take decisions, dismiss flow, and persistent following are not implemented end to end.

### Phase 4 — Memory and saves

- Memory manager and extraction helpers are in-memory primitives; there is no full sleep/wake UI flow, LLM compaction pipeline, tier compaction/retrieval integration, or app-persisted memory banks.
- SQLite store and branch manager exist, but browser play does not serialize/restore full world state, offer save/branch screens, create pre-interaction quick snapshots, or cancel in-flight calls on load.
- Relationship history and source-cited extraction are not integrated into trackers or persistence.

### Phase 5 — Content creation (next phase)

- **T5-01:** current importer handles SillyTavern JSON objects and basic lorebook/macros, but not PNG decoding, full field/lorebook fidelity, unresolved macro warnings, a card library/editor, or magic-wand review UI.
- **T5-02:** World Builder, topology/location/door editors, lorebook access enforcement, versioned live edits, validation UI, and starter templates are absent.
- **T5-03:** world/room draft generation and validated versioned world/preset package round trips are absent.

### Phase 6 — Presentation and diagnostics

- Scene view, observer panels, image generation, diagnostics, layout settings, and packaging code exist. Their current task checkmarks were premature because T5-02 remains a declared dependency. Revalidate Phase 6 after Phase 5 rather than treating it as an exit-gate pass.
- Image generation has not been exercised against an image endpoint. Weekly plans/memory banks in the observer are authored fixture examples, not simulation-generated data.

## Documentation Consistency Fixes

- Resume at **T5-01**. Keep Phase 6 implementation available, but defer its final completion check until T5-02 is done.
- Corrected the stale README task range from T6-07 to T6-06.
- `STATUS.md` now records Phase 5 as active and the feature gaps above. Original design doc remains unchanged.

## Verification Context

The latest browser-focused changes passed `npm run typecheck`, `npm test` (26 files, 49 tests), `npm run build`, and `npm run desktop:build --workspace=@rpg-sim/app`. Those checks establish build health, not completion of the missing roadmap features above.
