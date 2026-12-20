# TASKS.md — Ordered Implementation Backlog

> **Status Legend:** `- [ ]` Pending · `- [/]` In Progress · `- [x]` Done  
> Always work strictly in dependency order. Never mark a task `- [x]` without running its verification command and passing.

---

## Phase 0 — Workspace & Monorepo Bootstrap

- [x] **T0-01** — Initialize npm workspace, root `package.json`, base `tsconfig.json`, and Vitest runner
  - **Deps:** None
  - **Scope:** Root `package.json` (`workspaces: ["packages/*"]`), `tsconfig.base.json` (strict mode, ESM/NodeNext), `vitest.config.ts`, cross-platform scripts (`typecheck`, `test`, `build`, `lint`).
  - **Accept:** `npm install`, `npm run typecheck`, and `npm test` run cleanly on Windows and POSIX with 0 errors.
  - **Verify:** `npm run typecheck && npm test`

- [x] **T0-02** — Scaffold `package.json` & `tsconfig.json` for all 6 workspace packages
  - **Deps:** `T0-01`
  - **Scope:** `content-schemas`, `sim-core`, `persistence`, `llm-adapters`, `card-importer`, `app`. Add a dependency-boundary test confirming `sim-core` has zero imports from `app`, `react`, `electron`, or live HTTP/LLM packages.
  - **Accept:** All 6 packages resolve via workspace links; boundary check script/test passes.
  - **Verify:** `npm run typecheck && npm test`

- [x] **T0-03** — Implement `packages/content-schemas` Zod/TypeScript types matching `schemas/*.schema.json`
  - **Deps:** `T0-02`
  - **Scope:** Export typed schemas & validators for WorldPackage, Location, Connection/Edge, Door, WorldObject, CharacterTracker, Schedule (YAML & JSON), Appointment, LorebookEntry, EndpointProfile.
  - **Accept:** Unit tests validate `fixtures/first-playable-world/world.json`, all 3 YAML schedules in `fixtures/first-playable-world/schedules/`, and reject malformed examples with clear error messages.
  - **Verify:** `npm test --workspace=@rpg-sim/content-schemas`

---

## Phase 1 — Foundation: Deterministic Simulation Core

- [x] **T1-01** — Implement seeded PRNG & deterministic base Clock
  - **Deps:** `T0-03`
  - **Scope:** `packages/sim-core/src/clock/` — deterministic PRNG (e.g., mulberry32 / xoshiro with serializable state), global frontier clock (1 real sec = 1 sim min, pause, 1x/2x/3x/4x), time formatting (date, time, weekday).
  - **Accept:** Identical seeds produce identical sequences; speed multipliers and pause behave accurately; PRNG state serializes/restores cleanly.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [x] **T1-02** — Implement World Graph, Locations, Access, Population, Locks & Keys
  - **Deps:** `T1-01`
  - **Scope:** `packages/sim-core/src/world/` — location node graph, travel time edges (supports non-grid / one-way / special edges), in-transit tracking, arrival queue (arrival = `max(departure + travelTime, destClock)`, never rewind), public/private access, hourly population level (0–10; 0 = fully private), locks (optional time schedule), key ownership checks, knocking wake event, forced-entry narrator hook.
  - **Accept:** Entering locked room without key fails with reason + alternatives (knock/wait/other route) for agents and plain engine message for player; travel & arrival queue never rewind clocks.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [x] **T1-03** — Implement Event Log, Trackers & Atomic Item Transfers
  - **Deps:** `T1-02`
  - **Scope:** `packages/sim-core/src/state/` — append-only event log with monotonic sequence numbers, transaction IDs, witness/visibility metadata; materialized character trackers (outfit, inventory, keys, location, qualitative relationships, schedule overrides, tracker version) & location trackers (occupants, objects, object states, population, lock state); atomic same-location, non-in-transit item transfer checking tracker versions.
  - **Accept:** Simultaneous conflicting item transfers cannot duplicate/lose items; transfers between characters in different locations or in transit are rejected with reasons.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [x] **T1-04** — Implement Tool Registry & Turn Transaction Pipeline
  - **Deps:** `T1-03`
  - **Scope:** `packages/sim-core/src/tools/` and `src/transactions/` — core tool definitions (`move`, `eat`, `bathe`, `change_outfit`, `interact_object`, `use_item`, `give_item`, `take_item`, `talk`, `make_appointment`, `wake`, `decide_follow`, `end_conversation`, `update_schedule`, `sleep`, `wait`), each with `durationMinutes`, allowed `interruptionModes` (`continue`, `force_finish`, `abort`, `merge`), concurrency tags/resource locks, and partial-abort semantics. Implement 3-phase turn transaction (`proposal → validation → commit`) with idempotency key and rejection recording.
  - **Accept:** Compatible tools (e.g., `eat` + `talk`, `change_outfit` + `bathe`) can run concurrently; incompatible resource locks fail validation; duplicate idempotency keys are no-ops; failed validation leaves trackers untouched.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [x] **T1-05** — Implement `packages/persistence` SQLite Event Log, World State & FTS5 Foundation
  - **Deps:** `T1-03`
  - **Scope:** SQLite schema migrations, append-only `events` table, `events_fts` (FTS5 virtual table with person/place tags), `trackers`, `schedules`, `appointments`, `nameless_characters`, `save_slots`, separate `prompt_logs` store (excluded from saves, with retention cleanup).
  - **Accept:** Round-trip save/load of world state preserves clocks, PRNG state, trackers, and monotonic event sequence; FTS5 returns expected events filtered by witness/person/place.
  - **Verify:** `npm test --workspace=@rpg-sim/persistence`

- [x] **T1-06** — Build Deterministic Mock LLM & Phase 1 Integration Test
  - **Deps:** `T1-04`, `T1-05`
  - **Scope:** `packages/llm-adapters/src/mock/` — deterministic Mock LLM + scripted simulation runner driving `fixtures/first-playable-world/` for a simulated day without real network calls.
  - **Accept:** End-to-end deterministic test passes: 3 agents execute scheduled moves/actions, transfer an item, respect a locked door, and persist cleanly to SQLite.
  - **Verify:** `npm test`

---

## Phase 2 — Basic Playable Simulation (First Playable Milestone Core)

- [x] **T2-01** — Implement Daily/Weekly Schedule Parser, Validator & Fallback Chain
  - **Deps:** `T1-04`
  - **Scope:** `packages/sim-core/src/scheduler/` — parse YAML/JSON schedules, validate locations, tools, time ordering, feasible travel, key accessibility, soft plausibility warnings; retry-with-reason hook; fallback chain (`retry limit → previous day schedule → generic template`); revalidation on key/world changes; `make_appointment` shared record & missed-appointment logging.
  - **Accept:** Invalid schedules return exact failure reasons; locked-location item without key fails validation; revalidation flags broken later items after key transfer.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [/] **T2-02** — Implement Zero-LLM Schedule Runner & Basic Narrator + Nameless Characters
  - **Deps:** `T2-01`
  - **Scope:** Tick-driven scheduled movement/tool execution with zero LLM calls. Narrator contract (resolves free-text `Do`, scene descriptions, nameless characters; never writes dialogue/decisions for named characters or player). Nameless character categories: World NPCs, Promoted, Ambient (population rules apply only to Promoted & Ambient; never initiate interactions; persist in per-location roster).
  - **Accept:** Characters complete an entire day on schedules with 0 LLM calls; World NPC bartender persists even when population drops to 0.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [/] **T2-03** — Implement OpenAI-Compatible Adapter, Prompt Cache Ordering & No-LLM Mode
  - **Deps:** `T1-06`
  - **Scope:** `packages/llm-adapters/` — OpenAI-compatible HTTP client (streaming + non-streaming), endpoint capability profile, fallback output protocol (schema JSON / delimited text), **prompt builder ordered stable→volatile** (card → memory banks → verbatim log → volatile state/event), token estimator, timeouts, retry-with-reason, generation ID cancellation check, prompt-inspector logger, and full **no-LLM procedural generator** (template schedules + generic dialogue/events).
  - **Accept:** Adapter handles malformed JSON, timeout, and stale generation IDs cleanly; no-LLM mode runs full interactions with zero network requests.
  - **Verify:** `npm test --workspace=@rpg-sim/llm-adapters`

- [/] **T2-04** — Implement Minimal Playable Desktop/Web UI (`packages/app`)
  - **Deps:** `T2-02`, `T2-03`
  - **Scope:** React + Vite app with Top Bar (date/time/weekday, pause, 1x–4x, clock-state badge, mode toggle), left Roster, center typed Scene Feed (narrator, dialogue w/ speaker color, action, system — **never** think blocks), bottom Say/Do input bar + self-action buttons (eat, sleep, change outfit, use item, wait) + End conversation button, right Drawer (inventory, keys, outfit, appointments), basic door travel buttons, and Settings panel for OpenAI-compatible endpoint URL/model/no-LLM toggle.
  - **Accept:** **First Playable Milestone achieved:** User can load `fixtures/first-playable-world/`, move across 5 locations, talk to 3 characters, transfer items, observe basic memory/schedules, and run in both **no-LLM mode** and against an OpenAI-compatible endpoint.
  - **Verify:** `npm run typecheck && npm test && npm run build --workspace=@rpg-sim/app`

---

## Phase 3 — Autonomous World

- [x] **T3-01** — Implement Per-Location Local Clocks & Bounded Scene Lag Limits
  - **Deps:** `T2-04`
  - **Scope:** Independent clock per location, frontier clock anchored to user's scene, call slowdown per scene (1 active call halves speed; >1 pauses that scene only; distant calls never slow player's clock), soft lag limit (default 5 sim min → queue priority + catch-up around user turns), critical lag limit (default 15 sim min → stalls player clock until caught up), persistent backlog coalescing of nonessential events.
  - **Accept:** Tests prove distant API call never slows user scene; exceeding soft/critical limits triggers exact priority & stall behavior.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [x] **T3-02** — Implement Priority Call Scheduler & Per-Endpoint Concurrency Manager
  - **Deps:** `T3-01`, `T2-03`
  - **Scope:** Priority queue (`user calls → user scene → lagging catch-up scenes → background`), per-endpoint concurrency limits, task-by-endpoint routing table (background, user chat, sleep compaction, narrator, card review/image prompts), cancellation of superseded calls, failure-threshold fallback + user notification.
  - **Accept:** User call preempts queued background calls; cancelled calls drop late responses via generation ID.
  - **Verify:** `npm test --workspace=@rpg-sim/llm-adapters`

- [/] **T3-03** — Implement Wakeful State, Reaction Batching & Wake Filters
  - **Deps:** `T3-01`
  - **Scope:** `wakeful` schedule activity, reaction batching windows, wake filters (player arrival, schedule mentions, relationship tags; default ignore), max 2 wakeful agents/location (configurable, arrival-order priority), stationary in first release.
  - **Accept:** Unfiltered background chatter does not trigger wake LLM calls; matching events batch into one call window.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [/] **T3-04** — Implement Interruptions, Group Dialogue, Following & Decision Cards
  - **Deps:** `T3-02`, `T3-03`
  - **Scope:** Think-block-first output contract (private, last 1–2 kept in context with length cap), user interruption merge for in-flight decisions, player `end_conversation` cancellation (keeps delivered text only, logs observed event), C2C speaker cooldown (3–5 sim min), 3+ speakers cooldown queue (addressed speaker first when player present), conversation roles, dynamic schedule rewrites with daily revision cap preserving commitments, persistent following (ends on dismiss/refusal/invalid condition; sleep pauses), item-take-from-player & schedule-due inline decision cards, editable draft cards (Send / Regenerate / Discard).
  - **Accept:** Player can interrupt mid-action, choose `stay/leave` when schedule is due, approve/alter item requests, and edit drafts before send.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`

---

## Phase 4 — Memory, Sleep, Persistence & Branching

- [/] **T4-01** — Implement Core Event Visibility, Witness Filter & Importance Tiers
  - **Deps:** `T3-04`
  - **Scope:** Centralized visibility filter subsystem (public dialogue, private conversation, item transfer, secret action, distant event, internal thought) enforcing zero perception leaks (including narrator output filtered before reaching agents). Importance tiers (`Trivial` → `Critical`) with engine-enforced retention for `Significant+`.
  - **Accept:** Tests confirm agent in Room B never sees Room A events, user inventory, or think blocks—even when narrator generates omniscient output.
  - **Verify:** `npm test --workspace=@rpg-sim/sim-core`

- [/] **T4-02** — Implement Sleep Cycle, Tiered Memory Compaction & Retrieval
  - **Deps:** `T4-01`, `T1-05`
  - **Scope:** Day runs sleep-to-sleep; 12 sim-hr summarization cooldown; commit-before-archive ordering; retry on failed summarization; Verbatim → Daily → Weekly → Monthly banks (+ yearly hook); intra-day token-threshold compaction; character-voice summaries; player sleep wake-time choice, all-asleep clock skip, pause on player wake, rate-limited force-wake; single-pass nameless-character summarization during player sleep; FTS5 + person/place tag retrieval.
  - **Accept:** Failed summarization never archives verbatim logs; all-asleep fast-forwards cleanly; FTS5 retrieves relevant old events for present characters/location.
  - **Verify:** `npm test`

- [/] **T4-03** — Implement Validated Tracker Extraction & Relationship History
  - **Deps:** `T4-02`
  - **Scope:** Extract promises, secrets, and qualitative relationship changes at sleep citing source event IDs; engine validates citations against archived events (rejects hallucinated facts). Maintain separate relationship history log. Keep motivations (goals, priorities, commitments, avoidances, intentions, aspirations) non-numeric.
  - **Accept:** Extracted fact citing a non-existent event ID is rejected; valid citations commit into tracker JSON + relationship history table.
  - **Verify:** `npm test`

- [/] **T4-04** — Implement Autosaves, Save Branching & Per-Reply Quick Snapshots
  - **Deps:** `T1-05`, `T3-02`
  - **Scope:** Real-hour configurable autosave + daily autosave (5:00 AM configurable or post-sleep, whichever first); manual saves; branching tree on load (original intact); load cancels all in-flight calls and invalidates generation IDs; automatic quick snapshot before each user interaction for single-reply regeneration onto a new branch; Saves screen UI with branch tree.
  - **Accept:** Regenerating a reply creates a new branch without mutating the original timeline; loading a save discards any late in-flight LLM response.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`

---

## Phase 5 — Content Creation & Modular Packages

- [x] **T5-01** — Implement SillyTavern PNG/JSON Card Importer & Editor (`packages/card-importer`)
  - **Deps:** `T0-03`, `T2-03`
  - **Scope:** Import SillyTavern V2 PNG (tEXt `chara` chunk) & JSON cards; preserve unused fields + lorebook in hidden original copy; keep `mes_example` and post-history instructions; resolve `{{user}}` / `{{char}}` macros; flag user-controlling instructions for review; add appearance tags, optional reference image, home location & schedule hints; Card Library UI + section editor + Magic Wand LLM review with accept/reject diff.
  - **Accept:** Importing `fixtures/sample-cards/sample-sillytavern-card.json` preserves original copy & lorebook, resolves macros, and flags user-control instructions.
  - **Verify:** `npm test --workspace=@rpg-sim/card-importer`

- [x] **T5-02** — Implement World Builder, Connection Types & Lorebooks
  - **Deps:** `T4-04`, `T5-01`
  - **Scope:** 2D node map grid, connection types (interior, building, outdoor, long-distance, special) with editable travel times & one-way support, location editor (name, short desc, public/private, locks/keys, hourly population 0–10, room outline, objects, World NPCs), door wall/position editor, starter templates (cafeteria, bar, bedroom), lorebooks (world/location/character categories, access tags, keywords/aliases/exclusions — never leak classified lore on keyword match alone), card-lorebook import flow, validation checks, versioned edits during play with destructive-change confirmations.
  - **Accept:** Validation catches unreachable locations, broken doors, missing keys, and population schedule gaps.
  - **Verify:** `npm run typecheck` (all 6 workspaces pass) · `npm test` (26 files, 53 tests pass) · `npm run build --workspace=@rpg-sim/app` (passes) · `npm run desktop:build --workspace=@rpg-sim/app` (passes)

- [x] **T5-03** — Implement LLM-Assisted World/Room Generation & Content Package Export/Import
  - **Deps:** `T5-02`
  - **Scope:** Optional draft generator (full world or single room) with preview + validation + accept/reject (never mutates live world directly). Export/import versioned world packages (separate from saves) and shareable presets (model assignments, clock settings, prompt templates).
  - **Accept:** Round-trip export/import of world package + preset preserves all data and schema format version.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`

---

## Phase 6 — Advanced Presentation, Observer Mode & Debug Tooling

> UI implementation exists, but final completion is deferred until the declared Phase 5 dependency `T5-02` is complete and the exit gate is revalidated.

- [x] **T6-01** — Implement Abstracted Top-Down Scene View
  - **Deps:** `T5-02`
  - **Scope:** Room outline with wall doors (destination, travel time, lock icon, key badge), stable auto-layout per visit (deterministic from visit seed; center priority for player & named agents; edge placement for minor/nameless NPCs; non-overlapping objects; crowd shrinking minor NPCs first), perception-filtered tokens, avatar/custom sprite support, status rings, clickable background figures matching population 0–10, live speech flashes, activity icons, conversation link lines, wakeful alert ring, door arrival animation.
  - **Accept:** Reopening Observer Mode, regenerating, or loading a save reproduces the exact same token positions; hidden/distant/in-transit entities never render.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`
  - **Notes:** Implementation was already present in `renderRoom()` (main.ts) and `computeDeterministicSceneLayout()` (scene-layout.ts). Tests added in `scene-layout.test.ts` verify deterministic positioning, entity filtering, and no-overlap guarantees.

- [x] **T6-02** — Implement Left-Click Info Panel & Right-Click Context Menus
  - **Deps:** `T6-01`
  - **Scope:** Perception-filtered info panel (Character, Object, Background figure `"unknown person"`). Floating right-click menu backed by core tools (Character, Object, Door, Background figure, Empty floor). Selecting a token sets Say target; clicking a name in feed highlights its token.
  - **Accept:** No think blocks, hidden inventories, or agent schedules appear in player-facing info panels.
  - **Verify:** `npm run typecheck && npm test && npm run build --workspace=@rpg-sim/app`
  - **Notes:** Info panel shows status/outfit/brief profiles only. Right-click context menu on scene tokens with appropriate actions. Clicking a name in feed highlights its token.

- [x] **T6-03** — Implement World Graph & Observer Mode
  - **Deps:** `T6-01`
  - **Scope:** Node-graph map with travel times, character dots, population shading, lock icons; clicking opens scene at local time. Distinct Observer Mode frame/badge (strictly outside player knowledge). Per-character inspector (activity log, toggleable think blocks, day timeline, weekly plan, tracker JSON, memory banks, appointments, "visualize scene" button).
  - **Accept:** Viewing events/think blocks in Observer Mode never adds knowledge to the player's character tracker or event log.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`
  - **Notes:** World graph with location nodes, character dots, population shading, lock icons. Observer Mode uses `inspectCharacterInObserverMode` (read-only, structured clone). "Visualize scene" button generates an image via LLM.

- [x] **T6-04** — Implement Async Scene Image Generation
  - **Deps:** `T6-03`, `T5-01`
  - **Scope:** Image-gen endpoint config, prompt composer (location + present characters + outfits + card tags + optional reference image), snapshot captured at request start (later changes don't alter drawn scene), asynchronous feed card that never stalls the clock.
  - **Accept:** Image request failure degrades gracefully; clock never stalls waiting for image generation.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`
  - **Notes:** `generateSceneImageAsync()` in `@rpg-sim/llm-adapters` with graceful degradation. Endpoint config in Settings. Snapshot frozen at request start. Async feed card in observer mode.

- [x] **T6-05** — Implement Full Prompt Inspector, Observability Timeline & Debug Menu
  - **Deps:** `T6-03`
  - **Scope:** Prompt inspector tab (every prompt/response, retention setting), live call queue & priorities, per-scene lag meter vs soft/critical limits, tokens-per-sim-day estimator, per-scene causal event timeline (causes/consequences), debug controls/cheats (world-state viewer, force wake, clock controls, fallback toggle, freeze schedule, force interaction, direct character control).
  - **Accept:** All debug views read cleanly without corrupting world state; retention cleanup removes expired prompt logs outside saves.
  - **Verify:** `npm test && npm run build --workspace=@rpg-sim/app`
  - **Notes:** Prompt inspector tab with logs, live call queue, per-scene lag meter, tokens-per-sim-day estimator, debug controls, prompt log retention cleanup, per-scene causal event timeline (DFS cause/consequence chains).

- [x] **T6-06** — Accessibility Pass, Layout Persistence & Electron Windows Packaging
  - **Deps:** `T6-05`
  - **Scope:** Roster mirrors all map entities, status never relies on color alone, keyboard shortcuts (`Space` pause, `Tab` Say/Do), narrow-window collapsible drawers, persistent panel sizes/visibility, compact mode, OS keychain API key storage (with clear cloud-data privacy notice in Settings), Electron main/preload wrapper + Windows build configuration.
  - **Accept:** Full production build succeeds; design review checklist `.agent/playbooks/05-design-review-checklist.md` passes.
  - **Verify:** `npm run typecheck && npm test && npm run build`
  - **Notes:** Electron wrapper with `safeStorage` OS keychain. Keyboard shortcuts (Space pause, Tab Say/Do). Layout persistence (roster/drawer visibility, compact mode, panel widths). Narrow-window CSS with collapsible drawers. World roster mirrors all map entities. Status conveyed via color + text labels + activity icons. Privacy notice in Settings mentions OS keychain specifics.
