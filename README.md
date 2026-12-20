# LLM RPG Simulation

[![CI](https://github.com/Black-Ninja77/llm-rpg-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/Black-Ninja77/llm-rpg-sim/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js->=20.0.0-green)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue)](https://www.typescriptlang.org)
[![npm workspace](https://img.shields.io/badge/npm-workspace-cc3b5c)](https://docs.npmjs.com/cli/using-npm/workspaces)

A standalone desktop application for a **persistent roleplay world** where every named character is an independent LLM agent living on its own daily schedule. The user is one more character in the world, able to move, talk, act, and watch the rest of the world via Observer Mode.

> **Scripted by default, LLM by exception:** Schedules run with zero LLM calls; the model is called only when something unscripted happens.

## Features

- **Independent LLM agents** — Every named character lives on its own daily schedule with memory, perception, and dialogue.
- **Scripted-first engine** — Runs deterministically without LLM calls; the model is invoked only for unscripted events.
- **Engine authority** — LLMs propose actions; the engine validates and commits them atomically.
- **SillyTavern card import** — PNG/JSON card import without losing important fields (lorebook preserved in a hidden copy).
- **Any OpenAI-compatible endpoint** — Works with any compatible API, and the entire app runs in **no-LLM mode** (failsafe + deterministic test harness).
- **Persistent world** — SQLite-backed storage with event logging, branching, and quick snapshots.
- **Perception & witness filtering** — Characters only know what they witnessed, were told, or can perceive.

## Quick Start

### Prerequisites

- **Node.js LTS** (20.x or 22.x recommended)
- **Git**

### Setup

```powershell
# Clone the repository
git clone https://github.com/Black-Ninja77/llm-rpg-sim.git
cd llm-rpg-sim-workspace

# Install dependencies
npm install

# Verify workspace health
powershell -ExecutionPolicy Bypass -File scripts/check-workspace.ps1

# Run type checking
npm run typecheck

# Run tests
npm test
```

## Project Structure

```
llm-rpg-sim-workspace/
├── packages/
│   ├── sim-core/          # Pure deterministic simulation engine (zero deps)
│   ├── persistence/       # SQLite storage, event log, FTS5, branches
│   ├── llm-adapters/      # OpenAI-compatible client, mock LLM, no-LLM
│   ├── card-importer/     # SillyTavern PNG/JSON importer
│   ├── content-schemas/   # Zod/JSON Schema definitions
│   └── app/               # Desktop UI shell (React + Vite + Electron)
├── docs/                  # Architecture docs, design spec, ADRs
├── fixtures/              # Starter 5-location, 3-character world
├── schemas/               # Machine-readable JSON Schemas
├── scripts/               # Cross-platform utility scripts
└── tests/                 # Integration tests
```

## Architecture

See the [architecture documentation](docs/architecture/) for detailed design decisions, invariants, data models, and contracts.

Key documents:

- [System Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md) — Module layout and boundaries
- [Invariants & Rules](docs/architecture/INVARIANTS_AND_RULES.md) — Non-negotiable architecture rules
- [Decision Status Matrix](docs/architecture/DECISION_STATUS_MATRIX.md) — Decided vs. Proposed vs. Open
- [ADR-001: Tech Stack](docs/architecture/ADR-001-tech-stack.md) — Technology choices

## Agentic Workflow

This repository is designed for **agentic development** — LLM coding agents can plan, implement, test, and verify changes autonomously.

| Harness | Entry Point |
| --- | --- |
| Universal / OpenCode | `AGENTS.md` |
| Claude Code | `CLAUDE.md` |
| Gemini CLI | `GEMINI.md` |
| Cursor | `.cursorrules` |
| GitHub Copilot | `.github/copilot-instructions.md` |
| Windsurf | `.windsurfrules` |
| Cline | `.clinerules` |

To start any agent: read `AGENTS.md` and execute the next task in `TASKS.md`.

## First Playable Milestone

Before building advanced UI or content editors, the roadmap targets a testable milestone:

- **3 named characters** + **5 locations** (fixture ready in `fixtures/first-playable-world/`)
- Daily schedules, conversations, item transfers, and basic memory
- Runs **both** in **no-LLM mode** and against a real **OpenAI-compatible endpoint**

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct, the development workflow, and pull request process.

## License

This project is licensed under the [MIT License](LICENSE).
