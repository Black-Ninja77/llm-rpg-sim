# Contributing to LLM RPG Simulation

Thank you for your interest in contributing! This document covers how to get started, the development workflow, and our guidelines.

## Getting Started

### Prerequisites

- **Node.js LTS** (20.x or 22.x)
- **Git**
- **npm** (comes with Node.js)

### Setup

```powershell
# Clone the repository
git clone https://github.com/<username>/llm-rpg-sim.git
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
│   ├── sim-core/          # Pure deterministic simulation engine
│   ├── persistence/       # SQLite storage, event log, branches
│   ├── llm-adapters/      # OpenAI-compatible client, mock LLM
│   ├── card-importer/     # SillyTavern PNG/JSON importer
│   ├── content-schemas/   # Zod/JSON Schema definitions
│   └── app/               # Desktop UI shell (React + Vite + Electron)
├── docs/                  # Architecture docs, design spec, ADRs
├── fixtures/              # Starter world data
├── schemas/               # Machine-readable JSON Schemas
├── scripts/               # Cross-platform utility scripts
└── tests/                 # Integration tests
```

## Development Workflow

We follow the **Orient → Claim → Implement → Verify → Record → Advance** loop:

1. **Orient** — Read `STATUS.md` and `TASKS.md` to find the next unchecked task.
2. **Claim** — Pick a task whose dependencies are all complete (`- [x]`).
3. **Implement** — Make your changes. Follow the architecture in `docs/architecture/`.
4. **Verify** — Run `npm run typecheck` and `npm test`. Ensure all tests pass.
5. **Record** — Update `STATUS.md` and `TASKS.md` with your changes.
6. **Advance** — Commit and push.

### Architecture Rules (Non-Negotiable)

- **Strict package boundaries:** `sim-core` must never import from `app`, Electron, React, or live LLM libraries.
- **Engine authority:** LLM output never mutates world state directly.
- **No hard numeric survival stats:** Use soft, suppressible prompt reminders.
- **No numeric relationship scores:** Relationships stay qualitative / LLM-driven.
- **Perception & witness filtering is core:** Every event carries participants, witnesses, location, visibility, and sensory metadata.
- **Player's scene first:** The user's scene is the frontier clock.
- **Never wedge:** Every LLM call has a timeout, retry, and fallback. The app must run in no-LLM mode.

## Commit Guidelines

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>

feat(scheduler): add event-driven schedule runner
fix(sim-core): correct perception filter for distant events
docs(adr): add ADR-002 for persistence strategy
test(card-importer): add PNG parsing tests
```

**Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`

## Pull Requests

1. Create a feature branch: `git checkout -b feat/your-feature`
2. Make changes and commit with conventional commit messages.
3. Ensure `npm run typecheck` and `npm test` pass.
4. Update `STATUS.md` and `TASKS.md` if relevant.
5. Open a Pull Request with a clear description of your changes.
6. Link any related issues.

## Reporting Issues

- Use the [Bug Report](.github/ISSUE_TEMPLATE/bug_report.md) template for bugs.
- Use the [Feature Request](.github/ISSUE_TEMPLATE/feature_request.md) template for new features.
- Search existing issues before opening a new one.

## Code of Conduct

Please read and follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
