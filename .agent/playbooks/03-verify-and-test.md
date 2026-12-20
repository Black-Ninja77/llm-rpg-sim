# Playbook 03 — Verify and Test

Before marking any task `- [x]` in `TASKS.md`:

1. Run the task's exact `Verify:` command (typically `npm run typecheck`, `npm test`, and/or `npm run build`).
2. Confirm **zero** TypeScript errors and **all** tests passing.
3. For tasks touching `sim-core` or `persistence`, verify determinism (same seed → identical event sequence) and invariant safety (no state mutation outside sanctioned writers, no clock rewind, no perception leak).
4. For tasks touching `llm-adapters`, verify timeout, malformed-output retry-with-reason, stale generation ID rejection, and no-LLM fallback.
5. Update `TASKS.md` (`- [x]`) and `STATUS.md` (append 1-line summary under `Completed Tasks`, record exact command + result under `Last Verification`, update `Next Recommended Task`).
6. If any test fails and cannot be fixed within scope, leave the task as `- [/]`, document the exact failure in `STATUS.md` under `Blockers / Decisions Needed`, and report clearly.
