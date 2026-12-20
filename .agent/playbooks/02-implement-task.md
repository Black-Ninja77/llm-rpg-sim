# Playbook 02 — Implement Task

1. Verify task dependencies in `TASKS.md` are all `- [x]`.
2. Double-check package boundaries in `docs/architecture/SYSTEM_ARCHITECTURE.md`:
   - `packages/sim-core` MUST remain pure and deterministic (no React, Electron, SQLite driver, or HTTP/LLM SDKs).
3. Double-check relevant invariants in `docs/architecture/INVARIANTS_AND_RULES.md`.
4. Reuse existing schemas (`schemas/*.schema.json`) and fixtures (`fixtures/`).
5. Write clean, strict TypeScript (no `any` or `@ts-ignore` shortcuts).
6. Keep scripts & paths cross-platform for Windows (`path.join`, no bash-only npm scripts).
7. Add focused Vitest unit/integration tests covering both happy path and failure/invariant cases.
8. Proceed to `.agent/playbooks/03-verify-and-test.md`.
