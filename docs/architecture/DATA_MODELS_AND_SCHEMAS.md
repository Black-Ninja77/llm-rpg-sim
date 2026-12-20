# Data Models and Schemas

Authoritative JSON Schemas live in `schemas/*.schema.json`. This document summarizes the full domain model across all 6 phases.

## 1. World, Locations & Graph

### `WorldPackage` (`schemas/world-package.schema.json`)
- `formatVersion`: semver string (e.g. `"1.0.0"`) for migration support.
- `id`, `name`, `description`, `revision`: versioned world edits increment `revision`; in-flight interactions finish on the revision they began with.
- `settings`: default clock speed, lag limits (`softMinutes`, `criticalMinutes`), autosave defaults.
- `locations[]`: `Location`
- `connections[]`: `LocationConnection`
- `items[]`: item definitions (including `isKey`, `description`).
- `characters[]`: initial named character definitions / references.
- `worldNpcs[]`: persistent service roles (`bartender`, `receptionist`, `shopkeeper`).
- `lorebook[]`: `LorebookEntry`

### `Location`
- `id`, `name`, `shortDescription` (feeds narrator descriptions)
- `access`: `"public" | "private"`
- `gridPosition`: `{ x, y }` (visual placement only — graph edges are authoritative!)
- `roomOutline`: width/height or polygon points + wall definitions for top-down view
- `doors[]`: `{ id, connectionId, wall: "north" | "south" | "east" | "west", position: number (0..1) }`
- `populationSchedule`: 24-entry hourly schedule (or time ranges) yielding level `0..10` (`0` = totally private)
- `lock`: `{ isLocked: boolean, schedule?: LockSchedule[], allowedKeyIds: string[] }`
- `objects[]`: `{ id, name, description, state, containerItems?: string[], hidden?: boolean }`

### `LocationConnection`
- `id`, `fromLocationId`, `toLocationId`
- `bidirectional`: boolean (supports one-way exits)
- `type`: `"interior" | "building" | "outdoor" | "long_distance" | "special"`
- `travelMinutes`: integer ≥ 1 (manual override always allowed; 1–2 min default for interior/building)

## 2. Characters & Trackers

### `CharacterTracker` (`schemas/character-tracker.schema.json`)
- `characterId`, `version` (optimistic concurrency integer incremented on every write)
- `locationId` (current location) or `inTransit`: `{ fromLocationId, toLocationId, departureSimTime, arrivalSimTime }` | `null`
- `outfit`: string / structured visible outfit descriptor
- `inventory`: `Array<{ itemId: string, quantity: number, metadata?: Record<string, unknown> }>`
- `keys`: `string[]` (subset or explicit references to key item IDs held)
- `status`: `"awake" | "asleep" | "busy" | "wakeful" | "following" | "in_transit"`
- `followingTargetId`: `string | null`
- `activeAction`: `{ toolName, startedAt, endsAt, allowedInterruptions } | null`
- `relationships`: qualitative map `{ [targetCharacterId]: { summary: string, tags: string[] } }` (no numeric scores)
- `motivations` *(optional, proposed)*: `{ goals, priorities, commitments, avoidances, intentions, aspirations }`
- `scheduleOverrides`: active overrides for the day
- `dailyRewriteCount`: integer checked against daily rewrite cap
- `lastSleepSummarizedAt`: simulated timestamp (12 sim-hr cooldown)

### `NamelessCharacter`
- `id` (assigned permanently for World NPCs & Promoted characters)
- `category`: `"world_npc" | "promoted" | "ambient"`
- `originLocationId`: always returns here when following ends
- `role` (e.g., `"bartender"`), `name?`, `briefProfile`, `voiceHint`
- `memorySummary`: compact single-pass summary updated during player sleep
- Never initiates interactions. Population level `≤ 1` hides/removes only `promoted` and `ambient` characters, never `world_npc`.

## 3. Schedules & Appointments

### `DailySchedule` (`schemas/schedule.schema.json`)
```yaml
day: "2026-12-21"
items:
  - time: "07:00"
    location: "bedroom"
    activity:
      tool: "change_outfit"
      args: { outfit: "uniform" }
  - time: "12:00"
    location: "cafeteria"
    activity:
      tool: "eat"
```
- `weeklySchedule`: less-detailed template used as context when generating daily schedules.
- Validations: valid locations, valid tools, chronological ordering, feasible travel time, accessible keys, soft plausibility warnings.

### `Appointment` (`schemas/appointment.schema.json`)
- `id`, `date` (`YYYY-MM-DD`), `time` (`HH:mm`), `locationId`, `participantIds[]`, `note`, `status`: `"scheduled" | "completed" | "missed" | "cancelled"`, `priority`.

## 4. Event Log, Visibility & Importance

### `WorldEvent`
- `seq`: monotonically increasing integer (authoritative ordering for identical timestamps)
- `id`: unique event ID
- `transactionId`: groups all events produced by one turn transaction
- `simTime`: simulated timestamp (epoch minutes or ISO-like sim datetime)
- `locationId`: location where event occurred
- `type`: e.g. `dialogue`, `action`, `move_depart`, `move_arrive`, `item_transfer`, `lock_denied`, `knock`, `sleep`, `wake`, `schedule_item`, `system`, `rejection`
- `participants`: `string[]`
- `witnesses`: `string[]` (computed by engine visibility filter)
- `visibility`: `"public_dialogue" | "private_conversation" | "item_transfer" | "secret_action" | "distant_event" | "internal_thought"`
- `sensory`: `{ audio?: boolean, visual?: boolean, range?: string }`
- `importance`: `"trivial" | "ordinary" | "significant" | "major" | "critical"`
- `payload`: typed event payload
- `causedByEventId?`: causal link for observability timeline

> **Think blocks** are stored separately for Observer Mode & Prompt Inspector, NEVER inside `WorldEvent` witness logs.

## 5. Memory Banks & Relationship History

- **Verbatim log:** all witnessed events of current sleep-to-sleep day (archived permanently on disk).
- **Daily bank:** 1 summary per day (written in character's voice), compacted after 7 dailies →
- **Weekly bank:** 1 summary per week, compacted after 4 weeklies →
- **Monthly bank:** 1 summary per month (+ future yearly tier hook).
- **Extracted facts:** `{ id, kind: "promise" | "secret" | "relationship_change", text, sourceEventIds[], verified: boolean, createdAt }`.
- **Relationship history:** append-only record of significant relationship events citing source event IDs.

## 6. Turn Transactions & Saves

### `TurnTransaction`
- `id`, `idempotencyKey`, `actorId`, `generationId`, `worldRevision`
- `phase`: `"proposal" | "validation" | "committed" | "rejected" | "fallback"`
- `proposals[]`: tool calls with arguments
- `accepted[]`, `rejections[]` (`{ tool, reason }`)

### `SaveSlot` & `Branch`
- `saveId`, `branchId`, `parentSaveId?`, `name`, `createdAtReal`, `simTime`, `isAutosave`, `isQuickSnapshot`
- Holds: event log cursor/data, memory banks, trackers, schedules, appointments, nameless rosters, local & frontier clocks, PRNG state, world revision, settings.
- Excludes: `prompt_logs` and plaintext API keys.

## 7. Endpoint Capability Profile (`schemas/endpoint-profile.schema.json`)
- `id`, `name`, `baseUrl`, `model`, `maxConcurrentRequests`, `timeoutMs`, `maxRetries`
- `capabilities`: `{ toolCalling, parallelToolCalls, streaming, structuredOutput, cancellation, usageReporting, multimodal }` (each `"untested" | "supported" | "unsupported"`)
- `fallbackProtocol`: `"none" | "schema_json" | "delimited_text"`
- Task assignments map: `background`, `userChat`, `sleepCompaction`, `narrator`, `cardReview`, `imagePrompt`.
