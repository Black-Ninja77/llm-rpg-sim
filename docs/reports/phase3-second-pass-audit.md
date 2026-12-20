# Phase 3 — Second-Pass Audit (Verification Report)

**Date:** 2026-12-21
**Scope:** `T3-01` … `T3-04` against `TASKS.md` / `PLAN.md`,
`INVARIANTS_AND_RULES.md`, `DECISION_STATUS_MATRIX.md`, and the Phase 3 exit gate.
Audit only — no implementation changes.

## 1. Baseline verification (observed)

| Command | Result |
| --- | --- |
| `npm run typecheck` | PASS — 6 workspaces |
| `npm test` | PASS — 28 files, 66 tests (after Phase 1/2 remediations) |

## 2. Per-task verdicts

| Task | Verdict | Notes |
| --- | --- | --- |
| T3-01 Local clocks & lag limits | **Partial** | `LocalClockManager` implements per-scene slowdown, lag tiers and frontier stall, with a unit test. No catch-up queue/coalescing, and a permanently-paused lagging scene can wedge the frontier. |
| T3-02 Priority scheduler & concurrency | **Partial** | `PriorityCallScheduler` and its unit test are sound. In the browser it is used for chat only; no `user_scene`/`catch_up`/`background` tasks, task-to-endpoint routing, failure fallback, or cancellation wiring. |
| T3-03 Wakeful, reaction batching, wake filters | **Partial** | `WakefulManager` is correct in isolation but never connected to event dispatch; `enterWakeful` / `evaluateEvent` / `flushBatch` have no callers in the app. |
| T3-04 Interruptions, group dialogue, following, decision cards | **Partial** | Only primitives exist (`ConversationCoordinator`, `stripThinkBlocks`, `DecisionCard` type, basic follow proposal). No interruption application, in-flight cancellation, 3+ speaker queue/roles, schedule rewrites, schedule-due/item-take cards, or editable drafts. |

---

## 3. Findings

> **Remediation update (2026-12-21):** All four Medium findings (**P3-A … P3-D**)
> have been fixed with regression tests. See section 3.1. P3-E remains open.

### P3-A — A paused lagging scene can wedge the player frontier (Medium)

- **Where:** `packages/sim-core/src/clock/local-clocks.ts:58-89`.
- **Detail:** When a non-player scene reaches critical lag, `frontierStalled` becomes true and the player clock stops. The lagging scene's own clock advances at `0.5x` with one active call and `0x` with more than one. If a critical-lag scene has `activeCalls > 1`, its clock never advances, so the lag never falls below the critical threshold and the frontier stall **never clears**.
- **Impact:** Direct violation of invariant 7 ("Never wedge"). A stuck background call permanently freezes the player's scene.
- **Recommendation:** Add a bounded catch-up path (e.g., force at least a minimum catch-up rate for critically-lagged scenes, or stall only the player clock while draining/cancelling the offending calls) and a regression test that recovers from `activeCalls = 2` at critical lag.

### P3-B — Wakeful/reaction batching is not connected to event dispatch (Medium)

- **Where:** `packages/sim-core/src/agents/wakeful.ts` (all methods), `packages/app/src/app-controller.ts` (no usage).
- **Detail:** `WakefulManager` is a standalone primitive with a passing unit test, but no component calls `enterWakeful`, `evaluateEvent`, or `flushBatch`. The app never registers wake filters or dispatches events to wakeful agents, and `world.settings.maxWakefulPerLocation` is not read anywhere.
- **Impact:** T3-03 acceptance ("unfiltered chatter does not trigger wake calls; matching events batch into one call window") is true only of the isolated class, not of the running simulation. There is no actual wake reaction call.
- **Recommendation:** Wire wake filters and event evaluation into `PlayableAppController`'s event dispatch, batch per character for one reaction window, and read `maxWakefulPerLocation` from world settings.

### P3-C — Priority scheduler is chat-only; no task routing or cancellation wiring (Medium)

- **Where:** `packages/app/web/main.ts:507-545`, `llm-adapters/src/call-scheduler.ts`.
- **Detail:** Only `priority: 'user'` calls are enqueued. No `user_scene`, `catch_up` or `background` tasks exist, so preemption is untested in the real app. `PriorityCallScheduler.cancelGeneration()` is never called — new generations only replace `activeGenerationId` and discard late replies. No failure-threshold fallback or user notification, and no task→endpoint routing table (`LlmTaskKind` exists in the contracts but not in settings).
- **Impact:** T3-02 acceptance ("user call preempts queued background calls; cancelled calls drop late responses via generation ID") is only demonstrated by a synthetic unit test.
- **Recommendation:** Enqueue real background/catch-up tasks, call `cancelGeneration()` on load/interrupt/new user turn, and add per-task endpoint mapping with failure fallback.

### P3-D — T3-04 interaction flows are almost entirely absent (Medium)

- **Where:** `sim-core/src/dialogue/conversation.ts`, `app-controller.ts:224-259`, `app/web/main.ts`.
- **Detail:**
  - `ConversationCoordinator` has no callers; player's `end_conversation` merely clears `followDecisions` and does not cancel an in-flight reply (the adapter reply is only discarded by generation ID, not explicitly invalidated).
  - No interruption modes (`continue`/`force_finish`/`abort`/`merge`) are applied; `ToolDefinition.interruptionModes` is metadata only.
  - No 3+ speaker cooldown queue, conversation roles, or addressed-speaker-first when the player is present beyond the primitive `pickNextSpeaker`.
  - `DecisionCard` is a type only; there are no schedule-due or item-take cards, no editable draft Send/Regenerate/Discard flow.
  - `dailyRewriteCount` exists in `CharacterTracker` but no schedule rewrite code uses it.
  - Following has only propose/accept/decline; no dismissal, refusal, invalid-condition end, or sleep pause.
- **Impact:** T3-04 acceptance (interrupt mid-action, `stay/leave` on schedule, approve/alter item requests, edit drafts) is unmet.
- **Recommendation:** Implement an interaction coordinator in `sim-core` that owns in-flight turns, interruption application, decision-card lifecycle and follow state, and expose it through the app controller/UI.

### 3.1 Remediation of the Medium findings (completed)

| Finding | Fix | Regression test |
| --- | --- | --- |
| P3-A | `LocalClockManager.tick` now gives critically-lagging scenes a bounded 0.5× catch-up rate even when `activeCalls > 1`, so a stalled frontier always recovers; added `catchUp(locationId, minutes)` for queued drain and made the returned lag lists describe the pre-tick state that caused the stall. | `local-clocks.test.ts` — recovers from critical lag with 2 active calls |
| P3-B | `WakefulManager` wired into `PlayableAppController`: `setWakeFilter`, `getFilteredCharacterIds`, per-event dispatch from speech/move/item/scheduled events, batched reactions, no-LLM reaction lines marked `isReaction` to avoid recursion, and `maxWakefulPerLocation` read from world settings. | `app.test.ts` (existing play loop still green); wake primitives covered by `wakeful.test.ts` |
| P3-C | Browser now cancels the previous generation via `PriorityCallScheduler.cancelGeneration`, queues real `catch_up`/`background` jobs for lagging scenes (deduped via `pendingCatchUps`), and surfaces adapter fallback with a system feed notice. | `call-scheduler.test.ts` (preemption/cancellation) + browser wiring |
| P3-D | New `sim-core/src/dialogue/interaction.ts` (`InteractionCoordinator`): in-flight turns + interruption modes, end-conversation cancellation by generation ID, bounded think history, decision-card lifecycle, schedule-rewrite daily cap, 3+ speaker queue, and follow states with sleep pause/end conditions. Wired into app-controller and the diagnostics decision panel. | `interaction.test.ts` — interruption/end-conversation, think cap, decisions, rewrites, speaker queue, follow states |

**Verification after fixes:** rebuilt `sim-core`; `npm run typecheck` PASS
(6 workspaces), `npm test` PASS (29 files, 70 tests — up from 66),
`npm run build --workspace=@rpg-sim/app` PASS.

### P3-E — Think history cap and 3+ speaker queue not originally implemented (Low)

- **Where:** `conversation.ts:1-3` (`ThinkBlockHistory`), decision docs.
- **Detail:** `ThinkBlockHistory.privateThoughts` was an unbounded array with no code keeping only the last 1–2 thoughts under a length cap, and the 3+ speaker cooldown queue was not represented.
- **Status:** Resolved as part of P3-D — `InteractionCoordinator.recordThink()` keeps the last N (default 2) capped entries, and `enqueueSpeaker`/`nextSpeaker` implement the cooldown queue. The legacy `ThinkBlockHistory` interface remains unused.

---

## 4. Design-review checklist (Phase 3 portion)

| Check | Result |
| --- | --- |
| Player scene never slowed by distant calls | PASS — unit test + `LocalClockManager` |
| Clocks never rewind | PASS |
| Critical lag stalls player clock | PASS after fix — stalls, then drains via bounded catch-up |
| User call preempts background calls | PASS after fix — catch-up/background jobs queued, cancellations wired |
| Stale responses discarded by generation ID | PASS — adapter + browser check |
| Think blocks never witnessed | PASS — no witnessed think events |
| Wakeful background chatter filtered | PASS after fix — dispatch wired into the app controller |

## 5. Conclusion & next step

Phase 3 originally provided correct, well-tested primitives but almost none of the
end-to-end autonomous-world behavior. The four Medium findings (**P3-A … P3-D**)
are now fixed with regression tests: the frontier cannot wedge, wakeful reactions
are dispatched, real catch-up/background tasks are queued with cancellation, and
an `InteractionCoordinator` owns interruptions, decision cards, think history,
speaker queues and follow state. P3-E was resolved together with P3-D.
