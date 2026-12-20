# AGENTS.md — Canonical Agent Instructions

**Read this file first.** This repository is an agentic-workflow-ready workspace for building the **LLM RPG Simulation** standalone desktop application described in `docs/design/ORIGINAL_DESIGN_DOC.md`.

If you were pointed at this directory with no further instructions, start working immediately using the **First-Turn Bootstrap Protocol** below.

---

## First-Turn Bootstrap Protocol

1. Read `STATUS.md` to see the current phase, active task, blockers, and handoff notes.
2. Read `TASKS.md` to find the next unchecked (`- [ ]`) task whose dependencies are all complete (`- [x]`).
3. Read only the docs relevant to that task (do **not** load every file blindly):
   - Engine invariants & hard rules → `docs/architecture/INVARIANTS_AND_RULES.md`
   - Module layout & boundaries → `docs/architecture/SYSTEM_ARCHITECTURE.md`
   - TypeScript interfaces & contracts → `docs/architecture/MODULES_AND_CONTRACTS.md`
   - Data models & schemas → `docs/architecture/DATA_MODELS_AND_SCHEMAS.md`
   - Decided vs. Proposed vs. Open → `docs/architecture/DECISION_STATUS_MATRIX.md`
   - UI & World Builder spec → `docs/architecture/UI_AND_WORLD_BUILDER_SPEC.md`
   - Original source design doc → `docs/design/ORIGINAL_DESIGN_DOC.md`
4. Follow the execution loop in `WORKFLOW.md`: **Orient → Claim → Implement → Verify → Record → Advance**.
5. Before finishing your session, update `STATUS.md` and `TASKS.md` so the next agent session can resume seamlessly with zero lost context.

---

## Project Mission (Summary)

Build a **standalone desktop app** for a persistent roleplay world where:
- Every named character is an independent LLM agent living on its own daily schedule.
- The user is one more character in the world, able to move, talk, act, and watch the rest of the world via Observer Mode.
- **Scripted by default, LLM by exception:** Schedules run with zero LLM calls; the model is called only when something unscripted happens.
- **The engine is the single authority:** LLMs propose actions; the engine validates and commits them atomically.
- **SillyTavern PNG/JSON cards** import without losing important fields (keeping unused fields and lorebook in a hidden copy).
- **Any OpenAI-compatible endpoint** works, and the entire app runs in **no-LLM mode** (failsafe + deterministic test harness).

---

## Target Default Stack (see `docs/architecture/ADR-001-tech-stack.md`)

The design doc suggests *(proposed)*: **Tauri or Electron with TypeScript and SQLite, with the sim core as a standalone module.**

For zero-friction Windows builds by LLM agents, the working default is:
- **Runtime / Monorepo:** Node.js LTS (20+ or 22+) with **npm workspaces** (TypeScript strict mode).
- **Packages:**
  - `packages/content-schemas` — Zod/JSON Schema definitions & validators for worlds, schedules, cards, endpoints, appointments.
  - `packages/sim-core` — Pure deterministic simulation engine. **Zero dependencies** on UI, desktop shell, or LLM providers.
  - `packages/persistence` — SQLite storage, event log, FTS5 retrieval, saves, branches, quick snapshots.
  - `packages/llm-adapters` — OpenAI-compatible client, capability profiles, output normalization, fallback protocols, mock LLM, no-LLM generator.
  - `packages/card-importer` — SillyTavern PNG/JSON importer, macro resolver (`{{user}}`, `{{char}}`), lorebook extractor, card diffing.
  - `packages/app` — Desktop UI shell (React + Vite + TypeScript; Electron wrapper for desktop packaging, runnable in browser dev mode).
- **Testing:** `vitest` (fast, deterministic unit + integration tests with seeded RNG and Mock LLM).

> You may propose switching Electron → Tauri only if the user asks or an ADR is added and approved. Until then, follow `ADR-001-tech-stack.md`.

---

## Non-Negotiable Architecture Rules

Every change must uphold these invariants (full list in `docs/architecture/INVARIANTS_AND_RULES.md`):

1. **Strict package boundaries:** `packages/sim-core` MUST NEVER import from `packages/app`, Electron, React, or live LLM network libraries.
2. **Engine authority:** LLM output never mutates world state directly. All state mutations go through sanctioned writers (validated tool calls, engine rules, validated sleep extraction, or explicit user manual edits).
3. **No hard numeric survival stats:** Never add hunger/thirst/fatigue meters that override narrative control. Use soft, suppressible prompt reminders derived from schedule + time of day.
4. **No numeric relationship scores:** Relationships stay qualitative / LLM-driven. Keep structured relationship *history* records separate from current qualitative state.
5. **Perception & witness filtering is a core subsystem:** Every event carries `participants`, `witnesses`, `locationId`, `visibility`, and `sensory` metadata. Characters only know what they witnessed, were told, or can perceive. Think blocks are **never** recorded as witnessed events.
6. **Player's scene first:** The user's scene is the frontier clock. Player speech costs 0 simulated time; player is exempt from agent cooldowns/interruption rules (world rules like locks/keys/narrator rulings still apply).
7. **Never wedge:** Every LLM call has a timeout, retry-with-reason, generation ID check (discard stale responses!), and programmatic fallback. The app must run completely in **no-LLM mode**.
8. **Prompt cache ordering:** Always build prompts from most stable to most volatile: (1) Character card → (2) Memory banks (monthly, weekly, daily) → (3) Today's verbatim log → (4) Time, location, tracker JSON, soft reminders, current event.
9. **Everything is inspectable:** Log every prompt and response to the prompt inspector store (kept outside save files, with retention cleanup).
10. **Decided vs. Proposed vs. Open:** Check `docs/architecture/DECISION_STATUS_MATRIX.md`. Implement *Decided* rules faithfully. Implement *Proposed* items as configurable working defaults. Never hard-code *Open Questions* in a way that prevents easy revision.

---

## Operating System & Shell Conventions (Windows Primary)

This workspace is designed to be extracted and run on **Windows** (PowerShell / cmd / Git Bash):
- Use forward slashes (`/`) or Node's `path.join` / `path.resolve` in code and configs. Never hardcode POSIX-only paths (`/tmp/...`) or Windows drive letters (`C:\...`).
- Use cross-platform npm scripts (avoid bash-only syntax like `export FOO=bar && ...` or `rm -rf` inside `package.json` scripts; use Node scripts instead).
- Store API keys in the OS keychain (never commit `.env` secrets or plain-text API keys).
- Keep line endings consistent via `.editorconfig` and `.gitattributes`.
- On Windows, verify workspace health with:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/check-workspace.ps1
  ```
  (POSIX alternative: `./scripts/check-workspace.sh`).

---

## Definition of Done (Per Task)

A task in `TASKS.md` may only be marked `- [x]` when:
1. All acceptance criteria listed for that task are met.
2. Code compiles with strict TypeScript (`typecheck` passes).
3. Relevant automated tests pass (using deterministic seeded RNG / Mock LLM where applicable).
4. No invariant in `docs/architecture/INVARIANTS_AND_RULES.md` is violated.
5. `TASKS.md` and `STATUS.md` are updated with exact commands run and observed results.

---

## When to Stop and Ask the User

Do **not** stall on minor implementation choices—pick the documented working default, note it in `STATUS.md`, and keep building.
Stop and ask the user **only** when:
- A task requires a real external API key or paid endpoint that is not configured (build & test against Mock LLM / no-LLM mode first).
- An existing decision in `DECISION_STATUS_MATRIX.md` marked `DECIDED` conflicts directly with a blocker or user instruction.
- A destructive operation would delete user data, save files, or overwrite the original design document.
