# Phase 2 — Second-Pass Audit (Verification Report)

**Date:** 2026-12-20
**Scope:** `T2-01` … `T2-04` against `TASKS.md` / `PLAN.md`, `INVARIANTS_AND_RULES.md`,
`MODULES_AND_CONTRACTS.md`, `DECISION_STATUS_MATRIX.md`, `ADR-001-tech-stack.md`
and the First Playable Milestone exit gate. Audit only — no implementation changes.

## 1. Baseline verification (observed)

| Command | Result |
| --- | --- |
| `npm run typecheck` | PASS — 6 workspaces |
| `npm test` | PASS — 26 files, 59 tests (after the Phase 1 fixes) |
| `npm run build --workspace=@rpg-sim/app` | PASS (note: this script is only `tsc -p`; the browser bundle is `desktop:build`) |

## 2. Per-task verdicts

| Task | Verdict | Notes |
| --- | --- | --- |
| T2-01 Schedule parser / validator / fallback | **Partial** | Schema validation, lock/no-key and time-order checks, and a primary→previous-day→generic fallback chain exist. Missing feasible-travel validation, retry-with-reason hook, and revalidation after key/world changes. |
| T2-02 Zero-LLM runner + narrator + nameless | **Partial** | Runner executes due items with 0 LLM calls; `NamelessRoster` preserves World NPCs at population 0. No narrator resolver exists; no full-day test; blocked moves are silently skipped. |
| T2-03 OpenAI adapter / prompt ordering / no-LLM | **Partial** | Stable→volatile prompt builder and no-LLM fallback work; timeout, malformed JSON and stale-ID handling exist. Missing retry-with-reason, streaming, output normalization and the documented adapter contract. |
| T2-04 Minimal playable UI | **Partial** | Browser loop supports load/move/talk/transfer/schedules/no-LLM/live endpoint. Player speech is not committed as an event, free-text Do is a generic stub, and the UI is imperative DOM rather than the ADR-001 React stack. |

---

## 3. Findings

> **Remediation update (2026-12-20/21):** All four Medium findings (**P2-A … P2-D**)
> have been fixed with regression tests. See section 3.1. Low findings remain open.

### P2-A — Player speech is never committed to the engine (Medium)

- **Where:** `packages/app/src/app-controller.ts:289-303` (`say`), `packages/app/web/main.ts:526-527` (live reply).
- **Detail:** `say()` pushes the player line to the in-memory feed and, in no-LLM mode, pushes a generated reply — but never calls `pipeline.execute` with `talk` and never appends a `SimEvent`. The live path pushes the adapter reply straight to the feed as well.
- **Impact:** Other characters cannot perceive player speech; the event log has no dialogue events; witness/visibility metadata is bypassed. This conflicts with invariant 1 (all state changes via sanctioned writers) and the perception subsystem (invariant 5), and undermines the "talk to 3 characters" acceptance criterion — it works only as a UI illusion.
- **Recommendation:** Commit a `talk` event (participants = speaker + addressee, witnesses = same-location occupants, visibility from target/scope) in both no-LLM and live paths; cost 0 sim minutes as required.

### P2-B — Narrator / free-text `Do` has no resolver (Medium)

- **Where:** `app-controller.ts:247-259` (`recordContextAction`), `main.ts:1657`, `tools/registry.ts:23`, `transactions/pipeline.ts:128-129`.
- **Detail:** Free-text Do only produces a generic `do_here` event whose summary is `"attempted an action here: <text>"`. There is no narrator component that resolves free text into a scene description, nameless-character dialogue, or validated tool proposals, and no visibility-filter pass over narrator output.
- **Impact:** T2-02's narrator contract (all-seeing resolver; voices nameless characters; never writes named characters or the player; filtered output) is entirely absent. This is also the largest gap called out in `docs/reports/roadmap-gap-audit.md`.
- **Recommendation:** Add a narrator module in `sim-core` that proposes validated tool calls / scene narration and routes generated text through `filterEventsForObserver` before it reaches any character or the player feed.

### P2-C — Adapter misses retry-with-reason, streaming, normalization and inspector logging (Medium)

- **Where:** `packages/llm-adapters/src/openai-adapter.ts`, `src/index.ts`, `MODULES_AND_CONTRACTS.md:41-67`.
- **Detail:** `profile.maxRetries` is never read — there is no retry loop, so malformed JSON/timeouts go straight to fallback without retrying with the exact failure reason (invariant 5, DECIDED). There is no `streamSpeech`, no `NormalizedAgentTurn`, no `LlmAdapter` interface, no schema-JSON/delimited-text output normalization, and no adapter-level prompt logging (the browser logs separately in `main.ts`). The generation-ID check happens only after `fetch` resolves, so stale calls still consume a network request (late responses are discarded, which is correct).
- **Impact:** Capability profiles and the documented adapter contract are unmet; retry behavior cannot be tuned via the endpoint profile.
- **Recommendation:** Implement `runTurn`/`NormalizedAgentTurn` with retry-with-reason (cap from profile), optional streaming, output normalization by `fallbackProtocol`, and a prompt-log hook; keep the stable→volatile builder as the prompt source.

### P2-D — Schedule validation/runner gaps: no full-day test, no retry, no revalidation (Medium)

- **Where:** `schedule-validator.ts:23-129`, `schedule-runner.ts:60-112`, `scheduler.test.ts`, `runner.test.ts`, `app.test.ts:88-101`.
- **Detail:**
  - `validateDailySchedule` warns on a missing direct connection but never checks whether the time gap is feasible for the edge's `travelMinutes` (scope says "feasible travel").
  - `ownedKeys` is a static input; there is no revalidation that flags later items broken after a key transfer (explicit T2-01 acceptance).
  - `ZeroLlmScheduleRunner.tick` marks `executedKeys.add(key)` **before** move validation; a blocked move skips the activity permanently with no retry-with-reason or alternative logging.
  - The only "full day" evidence is `app.test.ts` executing a single 08:01 `wakeful` item; `runner.test.ts` tests only `NamelessRoster`. No test runs 3 agents through a whole fixture day asserting 0 LLM calls.
- **Recommendation:** Add travel-feasibility errors, key-change revalidation, a capped retry/`skip` with reason, and a deterministic full-day integration test using `ZeroLlmScheduleRunner` + `MockLlmClient.getCallCount() === 0`.

### 3.1 Remediation of the Medium findings (completed)

| Finding | Fix | Regression test |
| --- | --- | --- |
| P2-A | `TurnTransactionPipeline` now has a `talk` branch that validates speaker/addressee co-location and commits a witnessed `talk` event (0 sim minutes). `PlayableAppController.speak()` commits both player and in-world lines; the live path in `main.ts` routes adapter replies through it too. | `app.test.ts` — two `talk` events, witnessed by the addressee, clock unchanged |
| P2-B | Added `sim-core/src/narrator/narrator.ts` — `resolveNarration()` resolves free-text Do into scene narration, voices only nameless characters, never speaks for named characters/player, and filters output per observer. `recordContextAction('do_here')` now uses it and emits a `narrator` feed item. World NPCs are registered from `worldNpcs`. | `narrator.test.ts` — Mara is present, no named-character dialogue, `toolProposals` empty, filter admits present characters |
| P2-C | `OpenAiCompatibleAdapter` now retries with the exact failure reason (`maxRetries`), supports `streamSpeech`, exposes `LlmAdapter`/`NormalizedAgentTurn` and normalizes `schema_json`/`delimited_text`, and accepts a prompt-inspector logger (browser path wired to `savePromptLog`). | `adapters.test.ts` — retry prompt contains `Retry reason: HTTP 500`; JSON/delimited normalization; logger receives entry |
| P2-D | Travel-feasibility errors and `revalidateScheduleAfterKeyChange` added; runner keeps retry counts with a cap and unique per-runner idempotency keys; `WorldGraph.findPath` enables multi-hop fixture travel (with `scheduleArrival` travel override). | `scheduler.test.ts` (`travel_time`, `key_lost`), `runner.test.ts` (retry then skip), `tests/phase2-integration.test.ts` (3 agents, full fixture day, `MockLlmClient.getCallCount() === 0`) |

**Verification after fixes:** `npm run build --workspace=@rpg-sim/sim-core`,
`npm run build --workspace=@rpg-sim/llm-adapters`, `npm run typecheck` (6 workspaces),
`npm test` (28 files, 66 tests — up from 59), `npm run build --workspace=@rpg-sim/app` — all PASS.

### P2-E — `importCard()` calls `require()` inside ESM browser code (Low)

- **Where:** `app-controller.ts:397`.
- **Detail:** `importSillyTavernCard` is already imported at line 16, but `importCard()` shadows it with `require('@rpg-sim/card-importer')`. In the browser bundle `require` is undefined, so importing a card from the Card Library would throw at runtime.
- **Recommendation:** Delete the `require` line and use the already-imported function.

### P2-F — UI is imperative DOM/TypeScript, not React as specified (Low)

- **Where:** `packages/app/web/main.ts` (~1,838 lines) vs `ADR-001-tech-stack.md`, `TASKS.md` T2-04.
- **Detail:** The playable UI is built with direct DOM manipulation and event listeners rather than React + Vite components. The app still uses Vite and TypeScript, so the deviation is limited to the view layer.
- **Recommendation:** Record an ADR documenting the imperative view layer as the working default, or plan a React migration; do not silently treat ADR-001 as satisfied.

### P2-G — No task-to-endpoint assignment matrix (Low)

- **Where:** `app-controller.ts:26-30` (`PlayableAppSettings`), `main.ts:486-545`.
- **Detail:** Settings expose a single endpoint/model pair used for chat, image prompts and card review. The design calls for per-task model/endpoint slots (background, user chat, sleep compaction, narrator, card review, image prompt); that routing table is Phase 3 work but the seed settings shape should support it.
- **Recommendation:** Extend settings to a `Record<LlmTaskKind, {endpoint, model}>` with a simple default that maps all tasks to the current single endpoint.

### P2-H — Thin no-LLM procedural generator (Low)

- **Where:** `llm-adapters/src/no-llm-generator.ts`.
- **Detail:** Replies are one canned sentence template; there is no procedural event/action generation. Schedules do run from templates, so no-LLM mode is functional, but "full interactions" are shallow.
- **Recommendation:** Expand with deterministic template pools seeded by the sim clock/PRNG, keeping zero network calls.

### P2-I — Self-action tools do not mutate hard state (Low)

- **Where:** `transactions/pipeline.ts` (no `eat`/`use_item` apply logic), `app-controller.ts:173-201`.
- **Detail:** `eat`, `use_item`, `bathe` etc. emit generic events and advance the clock but do not consume inventory or change outfit through the pipeline. This is the same root cause as Phase 1 finding P1-E.
- **Recommendation:** Fold into the P1-E tool-contract fix.

---

## 4. Design-review checklist (Phase 2 portion)

| Check | Result |
| --- | --- |
| Player speech costs 0 sim time | PASS — committed `talk` events, clock unchanged |
| Player scene never slowed by distant calls | PASS — `LocalClockManager` + tests |
| Clocks never rewind | PASS |
| Think blocks absent from Scene Feed | PASS — feed kinds exclude think |
| Narrator output passes visibility filter | PASS after fix — `resolveNarration()` filters per observer |
| No hard numeric survival/relationship stats | PASS |
| App runs end-to-end with no LLM configured | PASS (default `noLlmMode: true`) |
| Prompt cache ordering stable → volatile | PASS — `buildCacheOrderedPrompt` tested |
| API keys not committed | PASS (session-only key in `main.ts`) |

## 5. Conclusion & next step

Phase 2 originally delivered a working browser play loop but did **not** meet the
First Playable Milestone as specified: the two central interactions — talking and
free-text Do — bypassed the engine and the narrator. The four Medium findings
(**P2-A … P2-D**) are now fixed with regression tests. Low findings can be folded
into Phase 3/5 or an ADR.
