# UI & World Builder Specification

*(Note: In the original design doc, both the UI and World Builder sections are marked as first drafts for discussion. Treat layout choices as clean, configurable implementations.)*

## 1. Play Screen Layout

| Zone | Contents |
| --- | --- |
| **Top Bar** | Date, time, weekday; Pause & 1x–4x speed; Clock-state badge (`paused`, `slowed`, `stalled`); Save & Branch menu; Tabs: **Play**, **World**, **Cards**, **Saves**, **Settings**, **Inspector** |
| **Scene View** | Resizable & collapsible abstracted top-down view of current location (collapses to full-width feed) |
| **Scene Feed** | Perception-filtered typed entries: narrator descriptions, dialogue (portrait + speaker color), action lines, system lines (arrivals, locks). **Think blocks never appear here.** |
| **Input Bar** | `Say` (0 sim time, optional target chip) & `Do` (free text resolved by narrator) modes; self-action shortcuts (`Eat`, `Sleep`, `Change Outfit`, `Use Item`, `Wait`); always-reachable **End Conversation** button |
| **Roster (left, collapsible)** | Mirrors everyone on the map as an accessible list with status chips (e.g., eating w/ time left, wakeful, asleep), including nameless characters by role |
| **Drawer (right, collapsible)** | Player's inventory, keys, outfit, and appointments |

## 2. Top-Down Scene View

- **Abstracted room outline** with doors on walls (destination, travel time, lock icon, whether player holds key).
- **Tokens:** Player, named agents, nameless characters (smaller, labeled by role), important objects (containers, beds, keys, notable items).
- **Avatars / Sprites:** Circular icons with status ring; optional uploaded sprite override.
- **Stable auto-layout per visit:** Deterministic arrangement seeded per visit (entering a location generates a layout; Observer Mode, regeneration, or loading a save reproduces it). Player & named agents toward center; minor/nameless NPCs along edges; objects never overlap; crowding shrinks anonymous/minor NPCs first.
- **Perception rules:** Show only entities the player can perceive (never in-transit, distant, or hidden inside containers).
- **Background figures:** Count matches population level `0..10`. Clicking one asks the narrator to generate that person, adding them as a nameless character.
- **Live overlays:** Speech flashes, activity icons, conversation lines linking talking NPCs, alert ring on wakeful agents, arrival walk-in through doors.

## 3. Selection & Context Menus

- **Left click** → Info panel (perception-filtered only!):
  - *Character:* portrait, name, current activity + time left, visible outfit, player's relationship. No think blocks, inventory, or schedule.
  - *Object:* description & state (e.g., locked).
  - *Background figure:* `"unknown person"`.
- **Right click** → Floating context menu (backed by core tools):
  - *Character:* Talk, Give item, Ask to follow / Dismiss, Wake up (if asleep), Join conversation, Examine
  - *Object:* Use, Open, Take, Unlock (with key), Examine
  - *Door:* Go through, Knock, Unlock (with key)
  - *Background figure:* Talk to this person
  - *Empty floor:* Move here, Do something here (free text)
- Selecting a token sets the `Say` target; clicking a name in the feed highlights its token.

## 4. Inline Decisions & Draft Cards

- **Decision cards:** Schedule-due (`Stay` / `Let go`), follow request, item-take request (`Give willingly` / narrator-crafted `stolen`, `dropped`, or `forced`). Scene clock holds while waiting for an answer *(proposed)*.
- **Editable draft cards:** Narrator/agent output editable before commit with **Send**, **Regenerate**, **Discard**.

## 5. Other Screens

- **World & Observer Mode:** Whole-world node graph (travel times, character dots, population shading, lock icons). Distinct Observer frame color & badge (strictly outside story knowledge). Per-character inspector: activity log, toggleable think blocks, day timeline, weekly plan, tracker JSON, memory banks, appointments, "Visualize scene" button.
- **Inspector & Debug:** Prompt inspector (every prompt/response, retention setting), live call queue & priorities, per-scene lag meter vs. soft/critical limits, tokens/simulated-day estimator, causal event timeline, debug controls (world-state viewer, force wake, clock controls, fallback toggle, freeze schedule, force interaction, direct control).
- **Cards:** Library, PNG/JSON import, section editor, appearance tags, reference image, home location, schedule hints, Magic Wand diff view.
- **Saves:** Visual branch tree of save states, autosaves, manual saves, quick snapshots.
- **Settings:** Task-by-endpoint matrix (`background`, `userChat`, `sleepCompaction`, `narrator`, `cardReview`, `imagePrompt`), speeds, cooldowns, lag limits, auto-pause-on-input toggle, soft-reminder toggle, cloud privacy notice, OS keychain status.

## 6. Accessibility

- Roster mirrors every entity on the top-down map.
- Status never relies on color alone (always pair with icon/label).
- Keyboard shortcuts: `Space` pauses, `Tab` toggles `Say`/`Do`.
- Narrow windows collapse side panels into drawers.
- Panel sizes/visibility persist between sessions; compact mode available.

## 7. World Builder

- **2D node map grid** with authoritative graph edges (`interior` 1m, `building` 2m, `outdoor` 5m, `long_distance` 30m, `special` 1m — editable overrides, supports non-grid/one-way edges).
- **Location editor:** name, short description, public/private, locks & keys, hourly population `0..10`, room outline, objects, World NPCs.
- **Door editor:** wall placement, position `0..1`, destination connection, lock/key.
- **Starter templates:** cafeteria, bar, bedroom.
- **Lorebooks:** world / location / character categories with access tags, keywords, aliases, exclusions, priority, permanence, provenance. Never leak classified lore on keyword match alone.
- **Validation:** unreachable locations, doors without destinations, locked locations whose key exists nowhere, gaps in population schedules.
- **Versioned live edits:** editing increments world revision; in-flight interactions finish on prior revision. Destructive edits require confirmation listing affected entities.
- **LLM-assisted generation (optional):** turns description into draft world or single room for review/accept/reject (never mutates live world directly).
