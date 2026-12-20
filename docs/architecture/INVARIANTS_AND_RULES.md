# Invariants and Non-Negotiable Rules

These rules are distilled from `docs/design/ORIGINAL_DESIGN_DOC.md`. Any PR, task, or refactor violating them must be rejected.

## 1. Engine Authority & Sanctioned Writers
- **The engine is the single authority.** LLMs only *propose* actions; the engine validates against current state and commits atomically.
- **Sanctioned state writers only:** Hard state (outfit, inventory, keys, location, relationships, schedule overrides) changes **only** via:
  1. Validated tool calls
  2. Engine rules (e.g., scheduled arrival, clock ticks)
  3. Validated sleep extraction (citing valid source event IDs)
  4. Explicit user manual edits
- **Prose never mutates state.** Describing "she puts on her jacket" in dialogue never updates `outfit` without a committed `change_outfit` tool call.

## 2. Narrative Over Simulation
- **No hard numeric survival stats** (hunger, thirst, fatigue, energy bars) that can interrupt or derail user-directed stories. Soft, schedule-derived reminders are allowed and suppressible (and suppressed while following).
- **No numeric relationship scores.** Relationships are qualitative/LLM-driven; significant relationship changes are stored as structured history records separate from current qualitative state.

## 3. Perception, Privacy & Think Blocks
- **Knowledge follows perception.** A character knows only what it witnessed in its location, was told, or can currently observe (e.g., sees player's outfit, **never** player's inventory).
- **Omniscient narrator leak guard:** Narrator output ALWAYS passes through the centralized visibility/witness filter before entering any character's event log.
- **Think blocks are strictly private.** They appear only in Observer Mode (toggleable) and the Prompt Inspector. They are **never** recorded as witnessed events and **never** visible to other characters or the player's Scene Feed.
- **Observer Mode is outside the story.** Viewing a distant room or think block in Observer Mode never grants knowledge to the player's character.
- **Classified lorebook guard:** A lorebook entry existing in the world database never triggers into a character's prompt on keyword match alone; the character must pass its knowledge/access rules.

## 4. Clock & Player-First Rules
- **Player's scene is the frontier clock.**
- **Clocks never rewind.** Arrival time = `max(departureTime + travelTime, destinationClock)`.
- **Player speech costs 0 simulated time.** The clock keeps running while the user thinks/types (unless paused or optional auto-pause-on-input is enabled).
- **Player exemptions:** Player is exempt from agent time costs, cooldowns, and interruption rules. World rules (locks, keys, narrator rulings) still apply.
- **Distant calls never slow the player's scene.** Call slowdown applies strictly per scene (1 active call = 0.5× speed; >1 = pause that scene). Only exceeding the **critical lag limit** stalls the player's clock.

## 5. Never Wedge & Stale Response Protection
- **Every LLM call has a timeout.** A hung endpoint can never permanently freeze a clock.
- **Retry with reason → fallback.** Malformed JSON or failed tool validation retries with the exact failure reason up to the retry cap, then falls back programmatically.
- **Generation ID guard.** Every interaction carries a `generationId`. Cancelling, interrupting, restarting, or loading a save invalidates it. Late responses with stale IDs are discarded silently.
- **No-LLM mode works completely.** Schedules run from templates; dialogue and events fall back to procedural generation.

## 6. Transaction & Concurrency Safety
- **Atomic item transfers:** Both parties must be in the same location and not in transit. Tracker versions are checked at commit so simultaneous transfers cannot duplicate or destroy items.
- **Speech is decoupled from committed actions:** Retrying failed speech generation **never** re-runs already-committed tool actions.
- **Commit-before-archive for sleep:** Never archive verbatim event logs until the daily summary has committed successfully.

## 7. Prompt & Privacy Hygiene
- **Prompt ordering is fixed stable → volatile** to preserve cloud prompt caches and local KV caches:
  1. Character card
  2. Memory banks (monthly → weekly → daily)
  3. Today's verbatim witnessed log
  4. Time, location, tracker JSON, soft reminders, current event
- **Every prompt & response is logged** in the Prompt Inspector store (outside save files).
- **API keys live in the OS keychain**, never in plain-text config/saves.
