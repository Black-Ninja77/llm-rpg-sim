# WORKFLOW.md — Agentic Execution Loop

This document defines the exact step-by-step operating loop for any LLM agent working in this repository.

## The 6-Step Loop

### 1. Orient
- Read `STATUS.md`.
- Read the active task block in `TASKS.md` and its dependencies.
- Run workspace health check if starting a fresh session (`scripts/check-workspace.ps1` on Windows, `scripts/check-workspace.sh` on POSIX).
- Inspect existing files in the target package(s) before writing new code.

### 2. Claim
- In `STATUS.md`, set:
  - `Active Task`: `<Task ID> — <Title>`
  - `Session Status`: `IN_PROGRESS`
- Mark the task in `TASKS.md` as `- [/]` (in progress).
- Never claim two unrelated tasks at once unless they are tightly coupled and small.

### 3. Plan (Minimal)
- Identify the exact files to create or modify.
- Check `docs/architecture/INVARIANTS_AND_RULES.md` for invariants affecting the task.
- Check `docs/architecture/DECISION_STATUS_MATRIX.md` for any `PROPOSED` defaults you must keep configurable.
- Refer to `schemas/*.schema.json` and `fixtures/` before inventing test data.

### 4. Implement
- Keep edits strictly scoped to the claimed task.
- Follow package boundaries (`sim-core` has zero UI/LLM/Electron deps).
- Write tests alongside the implementation (deterministic seed + Mock LLM or no-LLM mode).
- If you encounter a design gap not covered in the docs, choose the simplest reversible default matching the design principles, and record it under **Assumptions / Decisions Made** in `STATUS.md`.
- Never silently change a `DECIDED` rule from `DECISION_STATUS_MATRIX.md`.

### 5. Verify
- Run the exact verification command(s) listed on the task (e.g., `npm run typecheck`, `npm test`, `npm run build`).
- If a check fails, fix the root cause and re-run. Never skip tests or suppress TypeScript errors with `@ts-ignore` / `any` hacks just to pass.
- See `.agent/playbooks/03-verify-and-test.md` for details.

### 6. Record & Advance
- Mark the task `- [x]` in `TASKS.md`.
- Update `STATUS.md`:
  - Move task to `Completed Tasks` summary (compact, 1 line per task).
  - Record exact verification commands + pass/fail results.
  - Set `Next Recommended Task` to the next unblocked `- [ ]` task.
  - Note any handoff context the next agent needs (file paths, quirks, pending follow-ups).
- If git is initialized and the user's workflow permits local commits, commit with message format:
  `feat(T1-01): concise summary` (or `chore(...)`, `test(...)`, `docs(...)`).

---

## Working Rules for Multi-Session Continuity

- **Small, complete slices:** Prefer finishing one full task cleanly with passing tests over leaving three half-built files.
- **No phantom progress:** Only mark `- [x]` after running actual verification commands and seeing them pass.
- **Context hygiene:** Read targeted doc sections and files. Do not dump `docs/design/ORIGINAL_DESIGN_DOC.md` into every prompt when `docs/architecture/*.md` already distills the section you need—use `ORIGINAL_DESIGN_DOC.md` to double-check exact wording or edge cases.
- **First Playable Milestone priority:** Follow `PLAN.md` sequentially. Do not jump ahead to Phase 6 (image generation, polished top-down SVG/Canvas art) before Phases 0–3 work end-to-end with tests.
- **Preserve the original design doc:** Never edit `docs/design/ORIGINAL_DESIGN_DOC.md`. Put all revisions/decisions in `docs/architecture/ADR-*.md` and `docs/architecture/DECISION_STATUS_MATRIX.md`.

---

## Reusable Playbooks (`.agent/playbooks/`)

| Playbook | When to use |
| --- | --- |
| `.agent/playbooks/01-start-session.md` | First turn of a new agent session or after compaction |
| `.agent/playbooks/02-implement-task.md` | While designing and coding a task |
| `.agent/playbooks/03-verify-and-test.md` | Before marking any task complete |
| `.agent/playbooks/04-handle-llm-and-no-llm-mode.md` | Working on prompts, adapters, retries, timeouts, or no-LLM mode |
| `.agent/playbooks/05-design-review-checklist.md` | Auditing a finished phase or milestone against the design doc |
