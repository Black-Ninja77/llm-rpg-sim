# System Architecture

## High-Level Design

The application is split into **six isolated modules** inside an npm workspace monorepo. Separation of concerns ensures that the simulation core can run headlessly, deterministically, and without any LLM or UI dependencies.

```text
+-------------------------------------------------------------------+
|                        packages/app                               |
|   React + Vite UI  ·  Top-Down Scene View  ·  World Builder       |
|   Observer Mode    ·  Prompt Inspector     ·  Electron Shell      |
+-----------+----------------+--------------------+-----------------+
            |                |                    |
            v                v                    v
+-------------------+ +------------------+ +------------------+
| packages/sim-core | | packages/        | | packages/        |
| Pure Deterministic| | llm-adapters     | | card-importer    |
| Engine            | | OpenAI-compat    | | SillyTavern      |
| Clock · Graph     | | Queue · Profiles | | PNG/JSON · Diff  |
| Scheduler · State | | Mock · No-LLM    | | Macros · Lore    |
| Tools · Visibility| +--------+---------+ +--------+---------+
+---------+---------+          |                    |
          |                    |                    |
          v                    |                    |
+-------------------+          |                    |
| packages/         |          |                    |
| persistence       |          |                    |
| SQLite · FTS5     |          |                    |
| Saves · Branches  |          |                    |
| Quick Snapshots   |          |                    |
+---------+---------+          |                    |
          |                    |                    |
          +--------------------+--------------------+
                               v
                +-----------------------------+
                | packages/content-schemas    |
                | Shared Zod + TS Contracts   |
                | World · Schedule · Tracker  |
                +-----------------------------+
```

## Dependency Rules (Strict DAG)

| Package | May Depend On | MUST NEVER Depend On |
| --- | --- | --- |
| `@rpg-sim/content-schemas` | `zod` (and minimal YAML parser) | Any other workspace package, UI, Node FS, network |
| `@rpg-sim/sim-core` | `@rpg-sim/content-schemas` | `@rpg-sim/app`, `react`, `electron`, `persistence`, live HTTP/LLM SDKs |
| `@rpg-sim/persistence` | `@rpg-sim/content-schemas`, `@rpg-sim/sim-core`, SQLite driver | `@rpg-sim/app`, `react`, `electron`, live HTTP/LLM SDKs |
| `@rpg-sim/llm-adapters` | `@rpg-sim/content-schemas` | `@rpg-sim/app`, `react`, `electron`, `persistence` |
| `@rpg-sim/card-importer` | `@rpg-sim/content-schemas` | `@rpg-sim/app`, `react`, `electron`, `sim-core`, `persistence` |
| `@rpg-sim/app` | All workspace packages above | Direct mutation of world state outside `sim-core` commands |

> **Verification rule:** `T0-02` adds an automated test verifying that `packages/sim-core` contains zero forbidden imports.

## Runtime Data Flow

### 1. Deterministic Tick (Zero LLM Calls)
1. Engine advances the frontier clock (player's scene) and eligible local clocks.
2. Scheduled items due at a scene's clock execute via `sim-core` tool validators and commit atomically.
3. Moving characters transition to `in_transit` and enqueue arrivals at destination (`max(departure + travelTime, destClock)`).
4. Observed events append to the event log with monotonic sequence numbers and witness/visibility metadata.

### 2. Unscripted Interaction / Turn Transaction
1. **Trigger:** Player input (`Say`/`Do`/action button), arrival, directed interaction, wakeful reaction window match, blocked schedule item, or bedtime.
2. **Priority Call Queue:** User call → User's scene → Lagging catch-up scenes (≥ soft limit) → Background.
3. **Generation ID:** Assign a unique `generationId` to the interaction; any cancel/interrupt/save-load rotates it so stale responses are discarded.
4. **Prompt Assembly (Stable → Volatile):**
   1. Character card (rarely changes)
   2. Memory banks: monthly → weekly → daily (sleep)
   3. Today's verbatim witnessed log (append-only)
   4. Time, location, tracker JSON, soft reminders, current event
5. **Proposal Phase:** Adapter normalizes LLM output into `{ think?, toolProposals[], speechIntent? }` (or fallback JSON / delimited protocol).
6. **Validation Phase:** `sim-core` checks permissions, locks, keys, tracker versions, concurrency tags/resource locks, and feasibility. Rejections return reasons for retry-with-reason (up to retry limit → programmatic fallback).
7. **Commit Phase:** Accepted changes commit atomically with a `transactionId` and idempotency key. Event log appends; trackers materialize the new state.
8. **Speech Phase:** In-character prose streams against the **committed** result. Retrying failed speech NEVER re-runs committed actions.
9. **Inspector Log:** Prompt + raw response write to the separate `prompt_logs` store (not included in saves).

### 3. Narrator & Witness Filtering
- The narrator receives the scene log, location tracker, local roster, and rolling global summary.
- Narrator resolves free-text player `Do` actions, ambiguous outcomes, scene descriptions, and nameless characters.
- **Narrator output ALWAYS passes through the Visibility & Witness Filter** before being delivered to any named character's witnessed log.

## Storage Separation

- **World Package** (`world.json` + assets + lorebooks): Read-only template during normal play; edited via versioned revisions in World Builder. Separate from saves so one world supports unlimited save branches.
- **Save Database** (SQLite): Event log, memory banks, trackers, schedules, appointments, nameless character rosters, clocks, PRNG state, branch metadata, quick snapshots, settings.
- **Prompt Inspector Log** (separate SQLite table/DB file): Excluded from save states; subject to age-based retention cleanup.
- **API Keys**: Stored in OS keychain (Windows Credential Manager via Electron `safeStorage` / keychain adapter), never inside save files or git.
