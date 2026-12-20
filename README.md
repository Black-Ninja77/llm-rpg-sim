# LLM RPG Simulation — Agentic Workspace

This repository is a complete, **agentic-workflow-ready workspace** generated from `docs/design/ORIGINAL_DESIGN_DOC.md`. It contains everything an LLM coding agent needs to plan, architect, implement, test, and verify the standalone **LLM RPG Simulation** desktop application without extra prompting.

## How to Use on Windows

1. **Extract** this `.zip` file to a short Windows path (recommended: `C:\dev\llm-rpg-sim-workspace` to avoid legacy Windows path-length limits).
2. **Prerequisites** (for Phase 0+ coding):
   - **Node.js LTS** (20.x or 22.x recommended, includes `npm`)
   - **Git** (optional, recommended for checkpoints/commits)
   - Verify anytime with PowerShell:
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts/check-workspace.ps1
     ```
3. **Point your agentic harness at this folder** — no long prompt needed. Root instruction shims are already wired for:
   - **Universal / Codex CLI / OpenCode** → `AGENTS.md`
   - **Claude Code** → `CLAUDE.md`
   - **Gemini CLI / Antigravity** → `GEMINI.md`
   - **Cursor** → `.cursor/rules/00-workspace-bootstrap.mdc` and `.cursorrules`
   - **GitHub Copilot** → `.github/copilot-instructions.md`
   - **Windsurf** → `.windsurfrules`
   - **Cline** → `.clinerules`
4. **If your harness asks for an initial message**, simply say:
   > `Start.` (or `Read AGENTS.md and execute the next task in TASKS.md.`)

## Workspace Map

| Path | Purpose |
| --- | --- |
| `AGENTS.md` | Canonical master instructions (single source of truth for all harnesses) |
| `STATUS.md` | Live progress tracker & session handoff state |
| `PLAN.md` | 6-phase roadmap + First Playable Milestone definition |
| `TASKS.md` | Ordered task backlog (`T0-01` → `T6-06`) with acceptance criteria and current completion state |
| `WORKFLOW.md` | Step-by-step agentic loop (Orient → Claim → Implement → Verify → Record) |
| `docs/design/ORIGINAL_DESIGN_DOC.md` | Exact verbatim copy of the original design document |
| `docs/architecture/` | Distilled architecture, invariants, data models, contracts, decision matrix, UI spec, and ADR-001 |
| `.agent/playbooks/` | Reusable execution playbooks (start session, implement, verify, LLM/no-LLM, design review) |
| `.agent/templates/` | Templates for task logs, ADRs, and bug reports |
| `schemas/` | Machine-readable JSON Schemas for schedules, appointments, trackers, endpoints, and world packages |
| `fixtures/` | Starter 5-location, 3-character milestone world, daily YAML schedules, and sample SillyTavern card |
| `packages/` | Monorepo package skeletons with strict boundary READMEs |
| `scripts/` | Cross-platform workspace verification scripts (`.ps1` and `.sh`) |

## First Playable Milestone

Before building advanced UI or content editors, the roadmap targets a testable milestone:
- **3 named characters** + **5 locations** (fixture ready in `fixtures/first-playable-world/`)
- Daily schedules, conversations, item transfers, and basic memory
- Runs **both** in **no-LLM mode** and against a real **OpenAI-compatible endpoint**
