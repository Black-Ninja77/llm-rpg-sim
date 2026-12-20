# `@rpg-sim/sim-core`

Pure, deterministic simulation engine.
- **Owns:** seeded PRNG, frontier & local clocks, lag limits, location graph, travel/arrivals, locks/keys/population, event log, trackers, atomic item transfers, tool registry, 3-phase turn transactions, scheduler, wakeful reactions, visibility/witness filter, sleep/memory compaction logic.
- **May depend on:** `@rpg-sim/content-schemas`.
- **Must NOT depend on:** `@rpg-sim/app`, `react`, `electron`, SQLite drivers, or live HTTP/LLM SDKs.
