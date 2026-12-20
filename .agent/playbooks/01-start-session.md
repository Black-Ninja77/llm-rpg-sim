# Playbook 01 — Start Session

Use this at the start of any new agent session or after context compaction.

1. Read `AGENTS.md` (if not already loaded automatically).
2. Read `STATUS.md`.
3. Inspect the active or next unblocked task in `TASKS.md`.
4. Run workspace health check:
   - Windows PowerShell: `powershell -ExecutionPolicy Bypass -File scripts/check-workspace.ps1`
   - POSIX: `./scripts/check-workspace.sh`
5. Read only the specific `docs/architecture/*.md` files tied to the task you are claiming.
6. Set `Active Task` and `Session Status: IN_PROGRESS` in `STATUS.md`, and mark the task `- [/]` in `TASKS.md`.
7. Proceed directly to `.agent/playbooks/02-implement-task.md`. Do **not** pause to ask permission unless a genuine blocker exists (see `AGENTS.md`).
