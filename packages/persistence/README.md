# `@rpg-sim/persistence`

SQLite persistence layer (with FTS5 memory retrieval).
- **Owns:** schema migrations, append-only `events` table, `events_fts` search index, trackers, schedules, appointments, nameless character rosters, save slots, branches, quick snapshots, and **separate** `prompt_logs` store (excluded from saves, with retention pruning).
- **May depend on:** `@rpg-sim/content-schemas`, `@rpg-sim/sim-core`, SQLite driver (`better-sqlite3` or compatible).
- **Must NOT depend on:** `@rpg-sim/app`, `react`, `electron`, or live HTTP/LLM SDKs.
