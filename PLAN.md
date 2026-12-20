# PLAN.md — Build Roadmap & Milestones

Derived directly from the **Suggested build order** in `docs/design/ORIGINAL_DESIGN_DOC.md`, expanded with Phase 0 (monorepo bootstrap) so an LLM agent can execute start-to-finish without guessing.

---

## Phase 0 — Workspace & Monorepo Bootstrap
**Goal:** Runnable TypeScript npm workspace with strict typechecking, Vitest, lint/format config, and package skeletons.
- Packages initialized: `content-schemas`, `sim-core`, `persistence`, `llm-adapters`, `card-importer`, `app`.
- Root scripts work identically on Windows PowerShell and POSIX shells.
- **Exit gate:** `npm run typecheck`, `npm test`, and fixture schema validation pass.

## Phase 1 — Foundation: Deterministic Simulation Core
**Goal:** Pure standalone `packages/sim-core` + `packages/content-schemas` + `packages/persistence` foundation with zero dependency on UI or real LLM providers.
- Seeded PRNG & deterministic clock (1 real sec = 1 sim min base, pause, 1x–4x speed).
- Node-graph locations, travel times, in-transit state, arrival queue, no clock rewinding.
- Public/private access, hourly population schedule (0–10), locks, keys, knock, forced-entry hook.
- Character & location trackers (materialized current state) + append-only event log with monotonic sequence numbers.
- Atomic item transfers, sanctioned state writers, tool registry (duration, interruption modes, concurrency tags/locks).
- Turn transaction pipeline (`proposal → validation → commit`) with idempotency keys and tracker versions.
- SQLite persistence schema + event log + basic FTS5 search.
- Mock LLM harness + deterministic automated tests.
- **Exit gate:** Full deterministic simulation test suite passes with zero LLM calls and zero UI code.

## Phase 2 — Basic Playable Simulation (First Playable Milestone Core)
**Goal:** Playable end-to-end loop with minimal UI/feed, player movement & actions, 3 named characters + 5 locations fixture, schedules, conversations, item transfers, basic memory, **no-LLM mode**, and real OpenAI-compatible adapter.
- Daily & weekly YAML/JSON schedule parser, validator, fallback chain (previous day → generic template).
- Zero-LLM scheduled execution + appointments (`make_appointment`).
- Player actions: Say (0 sim time, exempt from cooldowns), Do (narrator), self-action buttons (eat, sleep, change outfit, use item, wait), move through doors.
- Basic narrator agent + nameless characters (World NPC / Promoted / Ambient).
- OpenAI-compatible adapter with prompt cache ordering, timeouts, retry-with-reason, generation ID cancellation, and no-LLM failsafe.
- Minimal React + Vite desktop/browser UI (top bar clock controls, roster, feed, Say/Do input bar, drawer).
- **Exit gate (First Playable Milestone):** Run `fixtures/first-playable-world/` end-to-end with 3 characters & 5 locations both in **no-LLM mode** and against a **Mock/OpenAI-compatible endpoint**.

## Phase 3 — Autonomous World
**Goal:** Full multi-location autonomous simulation with bounded local clocks, asynchronous call scheduling, wakeful agents, interruptions, and following.
- Per-location local clocks + scene lag soft/critical limits (proposed defaults: 5 / 15 sim min) + call slowdown rules (1 call halves scene speed, >1 pauses that scene only).
- Priority call queue (user → user's scene → lagging scenes → background) + per-endpoint concurrency limits + cancellation.
- Wakeful state activity, reaction batching windows, wake filters, max 2 wakeful agents/location.
- Interruptions (`continue`, `force_finish`, `abort`, `merge`) + dynamic schedule rewrites with revision limit.
- Group dialogue (3+ speakers cooldown queue, 3–5 sim min per speaker), `end_conversation`, schedule-due decision cards, follow/dismiss flow.
- Item-take-from-player decision cards + editable drafts (Send / Regenerate / Discard).
- **Exit gate:** Automated multi-scene lag tests, wakeful reaction batching tests, interruption & stale-generation-ID tests all pass.

## Phase 4 — Memory, Sleep, Persistence & Branching
**Goal:** Full tiered memory, sleep cycle, visibility subsystem, fact extraction, retrieval, autosaves, branching, and per-reply quick snapshots.
- Core event visibility & witness filter subsystem + importance tiers (Trivial → Critical).
- Sleep cycle: player sleep/wake, all-asleep fast-forward, force-wake rate limits, 12 sim-hr summarization cooldown, commit-before-archive order.
- Memory banks: Verbatim → Daily → Weekly → Monthly (+ yearly hook), intra-day token-threshold compaction, character-voice summaries.
- Validated tracker extraction (promises, secrets, relationship changes citing source event IDs) + separate relationship history table.
- FTS5 + person/place tag retrieval from permanent archived logs.
- Nameless-character single-pass memory summarization during player sleep.
- SQLite autosaves (real-hour interval + 5:00 AM / post-sleep), manual saves, save branching, load cancels all in-flight generation IDs.
- Per-reply quick snapshots for single-reply regeneration onto a new branch.
- **Exit gate:** Memory compaction, visibility isolation (no leaks, no think blocks in logs), save/branch/regenerate tests pass.

## Phase 5 — Content Creation & Modular Packages
**Goal:** SillyTavern card import, character editor + magic wand, World Builder, lorebooks, templates, and exportable world/preset packages.
- SillyTavern PNG & JSON card importer (preserves hidden original copy, `mes_example`, post-history instructions, lorebook; flags user-controlling prompts; resolves `{{user}}`/`{{char}}` macros).
- Appearance tags, reference image slot, world fields (home location, schedule hints).
- Magic wand card review with accept/reject diff.
- World Builder: 2D node map grid, connection types & travel times, location editor, door placement editor, hourly population schedule editor, validation checks, starter templates.
- World info lorebooks (world/location/character categories, access tags, keyword/alias/exclusion rules — never leak classified lore on keyword match alone).
- Versioned world editing during play + destructive edit confirmations.
- Optional LLM-assisted world/room draft generation with preview & accept/reject.
- Content package export/import (world packages separate from saves; presets; format version field).
- **Exit gate:** Importing `fixtures/sample-cards/sample-sillytavern-card.json` preserves hidden copy & lorebook; World Builder validates & saves a world package.

## Phase 6 — Advanced Presentation, Observer Mode & Debug Tooling
**Goal:** Polished UX, abstracted top-down scene view, Observer Mode, async image generation, and full prompt inspector / debug suite.
- Abstracted top-down room view (automatic stable layout per visit, center priority, non-overlapping objects, doors w/ lock/key badges, background figures clickable to spawn nameless character, live speech/activity overlays & conversation lines).
- Left-click info panel (perception-filtered!) + right-click context menu for Character / Object / Door / Background figure / Empty floor.
- Observer Mode (distinct frame/badge, strictly outside story knowledge, per-character inspector: activity log, toggleable think blocks, day timeline, weekly plan, tracker JSON, memory banks, appointments).
- Async scene image generation endpoint integration (snapshot captured at request start; never holds the clock).
- Prompt inspector tab (outside saves, retention cleanup), live call queue, per-scene lag meter, tokens/simulated-day estimator, debug cheats (force wake, clock controls, fallback toggle, freeze schedule, direct control).
- Full accessibility pass (mirror roster list, non-color status, Space/Tab shortcuts, collapsible side panels, persistent layout preferences, compact mode).
- Electron desktop packaging for Windows (`.exe` / installer build config) + OS keychain integration for API keys.
- **Exit gate:** All 6 phases verified against `.agent/playbooks/05-design-review-checklist.md`.
