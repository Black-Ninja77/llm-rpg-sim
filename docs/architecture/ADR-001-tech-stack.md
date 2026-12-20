# ADR-001: Default Technology Stack

- **Status:** Accepted *(working default, derived from design doc's proposed stack)*
- **Date:** 2026-12-20
- **Source:** `docs/design/ORIGINAL_DESIGN_DOC.md` ("Suggested stack *(proposed)*: Tauri or Electron with TypeScript and SQLite, with the sim core as a standalone module.")

## Context

The workspace needs to be immediately buildable and testable on **Windows** by any LLM coding agent without requiring manual installation of exotic native toolchains (like Rust/Cargo/MSVC build tools unless strictly desired later).

## Decision

1. **Language:** TypeScript (strict mode, ESM) across all packages.
2. **Monorepo Tooling:** **npm workspaces** (ships built-in with Node.js LTS — zero extra package-manager installation required on Windows).
3. **Database / Persistence:** **SQLite** (with FTS5 enabled) for event logs, memory retrieval, saves, branches, and quick snapshots. Default driver recommendation: `better-sqlite3` (or Node 22+ `node:sqlite` / `sql.js` fallback if native rebuild friction occurs on Windows).
4. **Schema Validation:** **Zod** for runtime TypeScript validation, kept aligned with the JSON Schemas in `schemas/*.schema.json`.
5. **Testing:** **Vitest** for fast unit + deterministic simulation integration tests.
6. **Desktop Shell & UI:** **Electron + React + Vite + TypeScript**.
   - During Phases 2–5, the UI can be developed and tested quickly in browser dev mode via Vite (with a thin local Node/IPC bridge for persistence and LLM calls).
   - Phase 6 packages it as a standalone Windows desktop app with Electron and OS keychain API key storage (e.g., Electron `safeStorage` / `keytar`).
7. **Package Naming:** `@rpg-sim/<package-name>`.

## Alternatives Considered

- **Tauri + React + TypeScript + SQLite:** Smaller installer and lower memory footprint, but requires Rust toolchain + WebView2/C++ Build Tools on Windows. Because `packages/sim-core`, `packages/content-schemas`, `packages/llm-adapters`, `packages/persistence`, and `packages/card-importer` are decoupled from Electron, switching the outer shell from Electron to Tauri later requires changing only `packages/app`.

## Consequences

- Agents can run `npm install`, `npm run typecheck`, and `npm test` immediately with only Node.js LTS installed.
- Strict module boundaries prevent Electron/UI leakage into the simulation core.
