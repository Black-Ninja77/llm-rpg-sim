# LLM RPG simulation: design document

Dec 20, 2026 · @User

## Overview and goals

This is a standalone desktop app for a persistent roleplay world in which every character is an independent LLM agent. The user is one more character in that world: they move freely, talk to anyone in the same location, and can watch the rest of the world through an Observer Mode.

Goals:

- Characters live their own days on a schedule, whether or not the user is present.
- LLM calls are spent only where something unscripted happens, so the world stays affordable and fast on local models.
- Characters know only what they witnessed, were told or can perceive.
- Existing SillyTavern cards import without losing the information that matters.
- Any OpenAI-compatible endpoint works, and the app still runs with no LLM at all.

Existing LLM front-ends are unlikely to cover all of this, so the plan is a standalone application.

Items marked *(proposed)* are working defaults adopted for the first build and open to change. Everything else is decided. The remaining open questions are listed near the end and will be settled through testing once the build is playable.

## Design principles

- **The engine is the single authority.** The LLM proposes actions; the engine validates them against world state and commits them.
- **Scripted by default, LLM by exception.** Schedules run with zero LLM calls. The model is called only when something unscripted happens.
- **A narrator resolves what rules cannot.** An all-seeing narrator agent decides the outcomes of unscripted actions and voices nameless characters. It never writes for named characters or the player.
- **Knowledge follows perception.** A character knows only what it witnessed, was told or can currently observe.
- **State changes only through sanctioned writers.** Those are tool calls, the engine, validated sleep extraction and manual edits. Prose never changes outfits, inventory or location.
- **Narrative over simulation.** There are no hard survival stats that can derail a story the user is directing.
- **The player’s scene comes first.** It gets top priority for calls, scheduling and the clock. The player is exempt from agent time costs, cooldowns and interruption rules, but world rules (locks, keys, narrator rulings) still apply.
- **Never wedge.** Every LLM failure has a programmatic fallback, and the app can run with no LLM at all.
- **Everything is inspectable.** Every prompt and response is logged and viewable.

## World, locations and clock

A world contains multiple separate locations and multiple characters, plus nameless background characters controlled by the narrator. Characters can interact with the user and with each other only when they are in the same location. Locations form a node graph with travel times between them. Each location has a programmed tracker (occupants, objects, object states, population, lock state) that the engine maintains without LLM calls.

### Clock rules

| Rule | Behavior | Status |
| --- | --- | --- |
| Base speed | 1 real second = 1 simulated minute. Manual speed-ups of 2x, 3x and 4x. | Decided |
| Pause | A pause button lets the user stop the world while composing a message. | Decided |
| Player’s scene first | The user’s scene is the frontier clock and has top priority for calls and scheduling. | Decided |
| Local clocks | Each location has its own clock. Scenes may lag behind the frontier, within the limits below, so a conversation in a distant room never slows interactions elsewhere. | Decided |
| Speech with the user | Spoken dialogue that involves the user takes no simulated time. The clock keeps running while the user thinks or types. | Decided |
| Passing time | The player passes time by doing nothing; the clock ticks on. Sleeping skips time (see Memory and sleep). | Decided |
| Other actions | Tool actions take the duration defined for them (for example, eating takes about 20 minutes). | Decided |
| Call slowdown | Per scene: one API call in progress halves that scene’s clock speed (configurable). More than one stops that scene’s clock until the backlog clears. Calls in other scenes never slow the user’s clock. | Decided |
| Call timeouts | A hung call times out and triggers the fallback, so the clock can never freeze permanently. | Proposed |

### Travel and local clocks

- Locations form a node graph. Travel takes 1 to 2 minutes between adjacent locations, and longer only for specific niche locations.
- A traveling character is in transit and unavailable for interaction until it arrives.
- Arrivals queue at the destination. Arrival time is the later of departure plus travel time and the destination’s clock. Clocks are never rewound.
- Lag is strictly bounded, because a character 45 minutes behind the frontier would arrive in the user’s scene 45 minutes late for its schedule. There are two limits:
  - **Soft limit:** the lagging scene gets queue priority and is forced to catch up, scheduled around the user’s turns so it does not collide with them.
  - **Critical limit:** if exceeded, the user’s clock stalls until the scene has caught up.
  - Both are configurable. Proposed defaults *(proposed)*: 5 and 15 simulated minutes.

*(Proposed)* Before the critical limit is reached, a persistent backlog in a lagging scene defers or coalesces nonessential events. An optional setting pauses the clock automatically while the input field is focused, off by default.

### Locations, access, keys and items

- **Access.** Each location is public or private.
- **Population.** Public locations have a population level from 1 (sparsely populated, like a nature trail) to 10 (dense, like an urban train station). It changes with the time of day, and some places drop to 0 and become totally private, such as a school at midnight. It sets how many nameless characters can be present and influences the location tracker.
- **Locks.** Private locations can be locked, optionally on a time schedule, which prevents entry.
- **Keys.** Keys are special items. Each lock names the keys that open it, and characters and the player hold keys. Keys can be given away, taken or discarded.
- **Entering without a key.** The agent receives an error with the reason and alternatives (knock, wait, another route) and redoes its action. Retries are capped, after which the schedule item is skipped. The player gets a plain engine message with no LLM call.
- **Knocking.** Anyone inside receives a directed wake event and can let the visitor in.
- **Forced entry** (lockpicking, breaking in) is ruled on by the narrator.
- **Items.** Items transfer freely between agents and the player through tool functions that automatically update the relevant trackers. A transfer commits to both parties atomically, and both must be in the same location and not in transit. An agent that wants to take an item from the player must ask the user first. The user decides whether it is taken and how: given willingly, or through a narrator-crafted alternative (stolen, dropped, forcefully taken). Every response in this flow can be edited before it is sent. Taking an item from another character against their will is ruled on by the narrator.

## Agents: schedules and scheduler

Each agent writes its own day schedule at the start of the day, in a strict JSON or YAML format. The engine then executes that schedule with zero LLM calls, moving the character and running the scheduled tool actions at the right times.

```yaml
day: 2026-12-21
items:
  - time: "07:00"
    location: bedroom
    activity: { tool: change_outfit, args: { outfit: uniform } }
  - time: "12:00"
    location: cafeteria
    activity: { tool: eat }
```

Every item has a time, a location and an activity, and an activity can be a tool call.

### When the LLM is called

- Start of day, to generate the schedule.
- Another character or the user arrives in the same location, or speaks to the agent.
- The user interrupts the agent.
- A schedule item cannot execute (blocked or invalid).
- Bedtime, for sleep summarization.

### After an interaction

The agent chooses one of three outcomes:

1. Resume the intact schedule.
2. Rewrite the rest of its schedule based on what happened.
3. Follow the user, if asked. The character may decline, depending on its personality.

All activities, including tool actions that take time, can be interrupted by the user or by another character. While following the user, the engine moves the follower with the user and pauses its schedule. The conditions that end following are an open question.

### Wakeful state

Observed events are logged with no LLM call, and only directed interactions wake an agent. To let characters interact with each other on their own, an agent can include a **wakeful** activity (an idle, looking-for-interactions state) in its schedule.

- While wakeful, the agent reacts to observed events and chooses whether to intervene or to silently log the observation.
- Observed events are batched into reaction windows, not one call per event.
- Filters decide which events reach a wakeful agent: the player’s arrival, mentions in the agent’s own schedule (for example, “meet X at Y”), and relationship tags. Without a match, the default is to ignore.
- At most 2 wakeful agents per location (configurable), with priority by arrival order.
- Wakeful agents stay in place. Roaming is left for later *(proposed)*.

### Schedule generation and validation

- Each agent generates its schedule at the start of its day. The calls are staggered, and the context includes yesterday’s schedule, the weekday and upcoming appointments.
- A weekly schedule is also generated, less detailed than the daily one, and used as context for daily generation.
- Every generated schedule is validated: valid locations and tools, time ordering, feasible travel, and locations the agent can access with its keys.
- A failed validation is retried several times, giving the failure reason on each new attempt. If all attempts fail, the fallback is the previous day’s schedule, then a generic template.
- A schedule is revalidated when circumstances change, for example a key transfer that breaks a later item.

### Appointments

- Appointments are structured records: date, time, location, participants and a note.
- A `make_appointment` tool creates one record that every participant receives. Future appointments are appended to the schedule and referenced when generating the next day’s schedule.
- Missed appointments are logged.

### Schedule safeguards *(proposed)*

- Soft plausibility checks flag an odd but technically valid day as a warning, without making it a hard failure.
- Dynamic schedule rewrites have a revision limit per day and preserve existing commitments, so repeated interruptions cannot cause endless rewriting.
- Appointments are shared commitments with an explicit priority, so participants’ schedules cannot conflict silently.

## Narrator and nameless characters

The narrator is an authoritative, all-seeing agent that determines outcomes independently of the other agents.

- **Scope.** Deterministic cases (item transfers, keys, locks, movement) are handled by engine rules and never reach it. The narrator resolves the player’s free-text actions, ambiguous outcomes, scene descriptions and nameless characters.
- **Boundary.** It decides world outcomes and voices nameless characters. It never writes dialogue or decisions for named characters or the player. Its output passes through the witness filter, so characters receive only what they perceive.
- **Context.** Each call gets the scene’s log, the location tracker, the local roster and the global summary, so calls can run in parallel for lagging scenes.
- **Memory.** It keeps a rolling summary, generated daily and at token-limit intervals, holding world-level facts such as the roster, public events and world-state changes.
- **Model.** It has its own model slot. In no-LLM mode it falls back to rules and tables.

### Nameless characters

- **Creation.** They do not exist unless called for. When the player walks into a bar and looks for the bartender, the narrator generates a brief profile, including a voice hint.
- **Behavior.** They never initiate interactions. They can be told to follow, but they belong to their original location and return there as soon as following ends.
- **Population.** Ambient and promoted characters obey the location’s population level and vanish when it is 1 or lower. World NPCs do not (see the categories below).
- **Persistence.** Generated characters are saved in a per-location roster, so the same bartender is there on the next visit. A nameless character can be promoted: it is saved with an assigned identifier, stays narrator-controlled, and still never initiates interactions. Incidental pedestrians expire when they leave the scene.
- **Updates.** The narrator updates their information only when they are interacted with, never on its own.
- **Memory.** The narrator summarizes their memory in a single pass during the player’s sleep, with a much smaller token budget than standard memory banks and aggressive summarization.

### Nameless character categories

Population controls only ambient and promoted characters, so a sparsely populated bar never loses its bartender. There are three categories:

1. **World NPCs:** persistent service roles such as bartenders, receptionists and shopkeepers. They can be defined when the world is created, and they persist regardless of the population level.
2. **Promoted characters:** formerly incidental characters saved with a permanent identifier.
3. **Ambient characters:** pedestrians and other temporary background figures, generated on demand.

All three stay narrator-controlled and never initiate interactions.

## Interactions and dialogue

- **User to character.** The API call is prioritized and skips every wait. The character must respond, and the exchange costs no simulated time.
- **Interrupting.** The user can interrupt a character at any time. If a decision call is in flight, it is merged with the interruption: the agent receives the new event and responds with it in context. If the character is mid-action, the tool’s interruption rules apply (see Agent output, tools and think block).
- **Player exemptions.** The player is not bound by agent rules: speech costs no time, and there are no cooldowns or interruption rules. World rules still apply, such as locks and keys and narrator rulings.
- **Ending a conversation (player).** The player can end any conversation at will. The in-flight reply is cancelled, only the text already delivered is recorded, and an observed event is logged with no reaction call.
- **Character to character.** Dialogue has a per-speaker cooldown of 3 to 5 simulated minutes between turns.
- **Three or more speakers.** Turns queue in order of cooldown expiry, and each prompt includes the previous speaker’s response.
- **Ending a conversation (agent).** An `end_conversation` tool is offered to the agent when the turn cap or repetition limit is reached. It is also offered when the time comes to follow the current schedule item.
- **Schedule items due during a user conversation.** The agent asks the user whether to continue its schedule and leave, or to stay. The user decides.
- **Validation.** The engine checks every proposed action against the current world state and rejects stale or impossible ones with a reason. Agents write only their own speech and actions, never outcomes for other characters or the user.
- **Speaker selection with the user present** *(proposed)*. When the user and two or more characters share a room, the addressed character responds first and the others follow by cooldown queue.

### User input

- The user acts through action buttons and free text.
- **Action buttons** cover tool-backed actions such as eating, sleeping, changing outfit and interacting with character agents.
- **Free text** lets the user do anything. The narrator describes what the user did and rules on the outcome.

### Conversation roles *(proposed)*

Each character in a conversation has a role: active speaker, addressed participant, attentive listener, nearby observer or uninterested bystander. Roles feed the wake filters and reaction batching, so not every character in a room reacts to every line. A listener can stay silent, interrupt appropriately or leave without a generated line.

## State, trackers and perception

- **Character trackers.** Hard state lives in structured JSON fields (outfit, inventory, keys, location, current relationships, schedule overrides) and is inserted into the character’s prompt. It changes only through sanctioned writers, never through narration.
- **Sanctioned state writers.** Tool calls (for example `change_outfit`), the engine, validated sleep extraction (promises, secrets and relationship changes written into tracker fields) and the user’s manual edits. A relationship-update tool covers relationships during play.
- **Location trackers.** Each location has its own programmed tracker (occupants, objects, object states, population, lock state), maintained by the engine with no LLM calls.
- **Perception.** Knowledge is kept separate per character. A character sees only what is observable in its location: it can see the user’s outfit but not their inventory. Information about other places or people reaches a character only by witnessing it or being told.
- **Schedules.** Strict time, location and activity items in JSON or YAML. Activities can be tool calls (see Agents).
- **Needs.** There are no hard numeric needs such as hunger or thirst. The prompt may carry soft reminders (for example, “it’s nearly lunchtime”) derived from the schedule and time of day. This keeps a character from complaining about hunger in the middle of a quest the user is directing.
- **Reminder switch** *(proposed)*. Soft reminders are suppressed while a character is following the user, and can be turned off in settings.

### Motivations *(proposed)*

Each agent can carry an optional structured section of qualitative directives: goals, personal priorities, commitments, avoidances, current intentions and long-term aspirations. They are not numeric stats. They inform schedule generation and unscripted decisions, such as whether to leave work to accompany the player, and they never override hard engine rules.

### Knowledge, beliefs and suspicions *(proposed, later)*

Trackers can separate what a character knows (received or witnessed) from what it believes and what it suspects, with provenance for important entries. Alice can know that Bob left the room, suspect that he took the necklace, and believe that he cannot be trusted.

## Memory and sleep

A character remembers only events it witnessed, meaning events in its own location. Events are recorded for every witness: movement to a new location, all dialogue, and other interactions.

| Tier | Content | Created | Compacts into |
| --- | --- | --- | --- |
| Verbatim log | Every witnessed event of the day | Continuously | Daily bank, at sleep |
| Daily bank | One summary per day | At sleep | Weekly bank, at the first sleep after 7 days accumulate |
| Weekly bank | One summary per week | Compaction of 7 dailies | Monthly bank, after 4 weeks |
| Monthly bank | One summary per month | Compaction of 4 weeklies | Cap or yearly tier *(proposed)* |

### Sleep

At the end of the day, characters try to go to sleep. A day runs from one sleep to the next, not midnight to midnight.

- **Trigger.** Summarization starts as soon as a character falls asleep. A cooldown of about 12 simulated hours (configurable) must pass before the next summarization. If the character is asleep when the cooldown expires, summarization triggers mid-sleep.
- **Commit order.** The summary is committed before the verbatim log is archived, and a failed summarization is retried.
- Raw event logs stay on disk permanently. Only the summaries go into the prompt.
- Summaries are written in the character’s voice, to avoid assistant-style prose *(proposed)*.

### Player sleep and waking

- The player chooses a wake time. While the player sleeps, the world is still simulated.
- When every agent is asleep, the clock skips to the moment the first agent wakes. The clock pauses as soon as the player wakes.
- Agents and the player can be forced awake by a tool function when the waking party is in the same location. Waking is rate-limited so agents cannot wake the player needlessly.
- Each agent generates its schedule when it wakes (staggered, with the fallbacks described under Agents).
- Nameless-character memory is summarized by the narrator during the player’s sleep.

### Retrieval and additional safeguards

- **Retrieval.** Old details are found by searching the archived raw logs with SQLite full-text search plus person and place tags, triggered by who is present and the current event. No embeddings endpoint is required.
- **Intra-day compaction.** A token-threshold compaction runs during the day as a fallback if sleep is delayed or never happens.
- **Tracker extraction.** Promises, secrets and relationship changes are extracted into tracker fields, so repeated summarization cannot distort them. Each extracted fact cites the source events it came from and is validated against them, so the model cannot invent promises or relationship changes *(proposed)*.
- **Relationship history** *(proposed)*. Significant relationship events are kept as a record separate from the current relationship state and from narrative summaries.
- **Think blocks** are private to the thinker and are never recorded as witnessed events.

### Event visibility *(proposed)*

Every event carries metadata: participants, witnesses, location, visibility class and sensory information. Visibility filtering is a core engine subsystem, not something each feature implements on its own. The narrator may be omniscient internally, but everything it outputs is filtered to the audience that could perceive it.

| Event | Visibility |
| --- | --- |
| Public dialogue | Everyone who can hear it |
| Private conversation | Participants and eligible eavesdroppers |
| Item transfer | Participants and visual witnesses |
| Secret action | Only witnesses who could perceive it |
| Distant event | Nobody outside its information-sharing channels |
| Internal thought | Only the character who generated it |

### Event importance *(proposed)*

| Importance | Example | Memory treatment |
| --- | --- | --- |
| Trivial | Routine greeting | Compress aggressively |
| Ordinary | Casual conversation | Daily summary |
| Significant | Important promise | Preserve a structured record |
| Major | Relationship-changing event | Preserve in long-term memory |
| Critical | Major plot event | Explicit permanent record |

The model may suggest an importance, but the engine enforces retention for significant events and above. This supplements the memory tiers instead of replacing them.

## Agent output, tools and think block

Reasoning calls are disabled. Instead, each agent first writes a `think` block, in character, which acts as its reasoning and keeps the model’s default assistant persona out of the prose and behavior.

- The think block is visible in Observer Mode and the prompt inspector, and never visible to other characters.
- Only the last one or two think blocks stay in context, with a length cap *(proposed)*.
- Agents act through tool calls: eating, bathing, changing outfits, interacting with objects, using items, giving and taking items, talking to characters or the user, moving, making appointments, waking someone, deciding on a follow request, ending a conversation and updating their schedule.
- Every tool call is a proposal. The engine validates it before applying it (see Interactions).
- Several tool calls can be issued in one turn, for example `change_outfit` together with `bathe`.

### Output contracts

| Context | Format | Status |
| --- | --- | --- |
| Replies to the user | Think block, then state-changing tool calls (validated before anything is shown), then streamed in-character prose | Decided |
| Background decisions | Structured JSON | Proposed |
| Endpoint without reliable tool calling | Schema-constrained JSON or a delimited text protocol | Proposed |

If validation fails, the whole turn is retried with the reason before the user sees any speech.

### Duration, interruption and concurrency

Each tool declares how long it takes, which interruption modes it allows and which other tools it can run alongside.

- **Interruption modes:** `continue` (carry on while the interaction happens), `force_finish` (apply the end state at once), `abort` and `merge`. They apply when the player or another character interrupts a running action.
- **Scene-dependent choice.** A tool that allows several modes presents them to the agent as options, and the agent chooses based on the scene. For eating: a fire means abort and run; a calm chat means continue eating while talking; the user saying “hurry up” means finish eating at once.
- **Single-mode tools** offer no choice. Some tools can be forced to finish when the player interrupts, so the player never waits an in-game hour for a character to finish eating or changing.
- **Concurrency.** Compatible tools can run at the same time: eating while talking, using an item while talking, changing outfit while bathing.
- **Compatibility rules** are declared per tool, with default tags such as hands, body and voice and explicit overrides *(proposed)*.
- `force_finish` applies the end state atomically and logs it. `abort` must define its partial effect.

### Turn transactions *(proposed)*

- A turn has three phases. In the proposal phase the agent produces intended actions and dialogue intent. In the validation phase the engine checks permissions, state, concurrency and feasibility. In the commit phase the engine applies the accepted changes atomically and records the resulting events.
- Every proposal has a unique ID and an idempotency key. All events from one interaction share a transaction ID, and rejections are recorded with their reasons.
- Speech is generated against the committed result. If speech generation fails, only the speech is retried and committed actions are never re-run, so a transfer cannot happen twice.
- Each affected tracker carries a version that is checked at commit, so simultaneous item transfers cannot create stale inventory.
- Where compatibility tags are too coarse, a tool locks the specific resources it touches (an item, a door, a character’s hands) with read and write locks.
- The event log is the authoritative history of changes, and trackers are the materialized current state.

## LLM integration and prompt layout

The app talks to any OpenAI-compatible endpoint, local or cloud. Different models can be assigned to each kind of call:

- Background turns (schedule generation and unscripted decisions)
- User chats
- Sleep compaction
- Narrator (world outcomes, nameless characters and its rolling summary)
- Card review and image prompts *(proposed)*

### Prompt order

The prompt is ordered from most stable to most volatile, so cloud prompt caches and local KV caches stay valid as long as possible.

| Order | Section | Changes |
| --- | --- | --- |
| 1 | Character card | Rarely |
| 2 | Memory banks, monthly then weekly then daily | At sleep |
| 3 | Today’s verbatim log | Append-only |
| 4 | Time, location, tracker JSON, soft reminders and the current event | Every call |

Token budgets are counted per model, and estimated when an endpoint does not report usage *(proposed)*. A running estimate of tokens per simulated day belongs in the debug menu *(proposed)*.

### Call scheduling

Calls are queued by priority: the user’s calls first, then the user’s scene, then scenes catching up with the lag limits, then everything else. Each endpoint has a concurrency limit, and superseded calls can be cancelled.

### Endpoint capability profiles *(proposed)*

OpenAI-compatible endpoints differ in tool calling, parallel tool calls, streaming, structured output, cancellation, token usage reporting and multimodal input.

- Each endpoint has a capability profile recording what has actually been tested and works.
- An adapter layer normalizes model output into the internal action schema. It is its own subsystem, so simulation features never handle model-specific differences.
- The fallback output protocols plug into this layer.

### Keys and privacy

- API keys are stored in the operating system’s keychain.
- Cloud endpoints receive character and world data. The settings screen says so.

## Reliability and no-LLM mode

- **Retry with the reason.** When an agent’s turn fails (tool call failure, malformed JSON), the agent retries and is told why the last attempt failed. After a configurable retry limit, the engine falls back to a programmatic action, such as continuing the schedule or idling.
- **Timeouts.** Every call has a timeout, so a hung endpoint cannot freeze the clock.
- **No-LLM mode.** The whole app works without an LLM. Schedules come from templates, and dialogue and events come from generic randomly generated content. This is the true failsafe and doubles as a test harness.
- **Endpoint failure handling** *(proposed)*. After repeated failures the app switches to fallback behavior and notifies the user.
- **Mock LLM for tests** *(proposed)*. The sim core is kept separate from the UI and LLM layer so the clock, scheduler and memory can be tested deterministically.

### Generation IDs and stale responses *(proposed)*

- Every interaction carries a generation ID that changes when the interaction is cancelled, interrupted or restarted.
- A response is committed only if its generation ID is still current. Late responses are discarded, which matters for local servers that keep generating after a request is cancelled.
- Loading a save invalidates every outstanding generation ID.

## Character cards and import

The app imports standard SillyTavern PNG and JSON character cards. Fields the app does not use stay out of prompts but are kept in a hidden copy of the original card. `mes_example` and post-history instructions are kept as part of the character’s card information. Manual editing is encouraged.

- **Original card kept.** The unused fields, including any lorebook, stay in the hidden copy so the magic wand and re-imports can use them.
- **Magic wand.** After import, a button on the card screen asks the current LLM endpoint to review the card and restructure it for best practices in this app, while retaining all key information. The result is shown as a diff the user accepts or rejects *(proposed)*.
- **Tags.** Each card gets a new section of predefined appearance tags for image generation.
- **Reference image.** A card can carry an optional reference image, used by image-gen workflows that accept one.
- **Macros** *(proposed)*. `{{user}}` and `{{char}}` are resolved on import. Instructions that tell the model to control the user’s actions are flagged for review, because agents may only act for themselves.
- **World fields** *(proposed)*. The card screen also holds the character’s home location and schedule hints, which seed the first day’s schedule.

## Persistence and save states

Save states provide undo, regeneration and branching.

- **Autosaves** run every X hours (configurable). One more autosave runs each world day, at 5:00 AM (configurable) or after the player sleeps, whichever comes first.
- **Manual saves** can be made at any time.
- **Branching.** Loading a save can start a new branch, leaving the original intact.
- **Contents.** A save holds the event log, memory banks, trackers, schedules, clocks and settings. Prompt-inspector logs are not part of saves.
- **Loading** a save cancels all in-flight calls and invalidates their generation IDs.
- **Storage.** SQLite, which also powers memory retrieval. The sim core is a standalone module.
- **Finer-grained quick snapshot** *(proposed)*. A snapshot taken automatically before each user interaction would let a single reply be regenerated without loading an older save. Regeneration creates a new branch instead of overwriting the original timeline. A snapshot holds the world-state version, scene clocks, trackers, schedules and overrides, pending events, random-number state and model settings.

## Observer mode, image generation and debug tools

### Observer Mode

The user can watch characters anywhere in the world: their activity log, think blocks, schedule and tracker variables. The user can also generate an image of that character’s current scene. Observer Mode is outside the story: nothing seen there becomes knowledge for the user’s own character *(proposed)*.

### Image generation

The user can connect an image-generation endpoint to illustrate the current scene. The scene prompt is built from tracker and location state (who is present, their outfits, the setting) plus the card’s tags and optional reference image. Generation is asynchronous and never holds the clock *(proposed)*.

### Prompt inspector and debug menu

- A prompt inspector tab logs every prompt and response.
- A setting discards logs older than X.
- A full debug menu covers the rest. Candidate contents *(proposed)*: a world-state viewer, forced wake events, clock controls, a fallback-mode toggle and a token estimate per simulated day.

### Observability and Observer options *(proposed)*

- A per-scene event timeline shows clock advancement, scheduled activities, arrivals and departures, wake events, agent decisions, tool proposals and validation, committed changes, failed calls and fallbacks, and memory compaction. Selecting an event shows its causes and consequences.
- Observer Mode can hide think blocks.
- Image generation captures a snapshot of the scene and its timestamp when generation starts, so later changes do not alter what was drawn.

## User interface

The interface combines a feed of the story, a top-down view of the current location and a set of side panels. This whole section is a first draft for discussion, and nothing in it is decided yet.

### Play screen

| Zone | Content |
| --- | --- |
| Top bar | Date, time and weekday; pause and 1x to 4x speed; a clock-state badge (paused, slowed, stalled); save and branch menu; tabs for Play, World, Cards, Saves, Settings and Inspector |
| Scene view | The top-down view of the current location (see below) |
| Scene feed | Everything the player’s character witnesses, as typed entries: narrator descriptions, dialogue with a portrait and color per speaker, action lines and system lines such as arrivals. Think blocks never appear here |
| Input bar | Say and Do modes, an optional target chip, and buttons for self actions (eat, sleep, change outfit, use item, wait) |
| Roster (left, collapsible) | Everyone present with status chips (eating with time left, wakeful, asleep), including nameless characters by role |
| Drawer (right, collapsible) | Inventory, keys, outfit and appointments |

- **Say** is speech to an optional target and costs no time. **Do** is free text that the narrator resolves.
- The scene view and the feed sit side by side and can be resized. The scene view can collapse to leave a full-width feed.

### Play screen mockup

*Diagram: The scene view sits beside the feed, with menus and decisions in context (play screen wireframe · top bar, roster, scene view, feed, input bar, drawer)*

The top bar holds the clock and speed controls, the scene view sits beside the feed, and the Say and Do bar with the End conversation button stays at the bottom. Left click selects a token and fills the info panel, right click opens the floating menu, and schedule and item decisions arrive as cards in the feed.

### Top-down scene view

- **Abstracted layout.** Each location is drawn as a simple top-down room outline with its doors on the walls. It is a picture of the tracker state, not a physics simulation.
- **Tokens.** The player; agent characters; nameless characters (smaller, labeled by role); and important objects (containers, beds, keys, notable items).
- **Icons.** Characters appear as circular icons carrying their avatar image, with a status ring. The user can upload a sprite to show instead of the avatar.
- **Placement.** Positions are not fixed spots. The view lays tokens out automatically and may randomize them. The player and agent characters have priority and are placed toward the center. Anonymous and minor NPCs are placed along the edges. Objects never overlap each other. When a location is crowded, tokens shrink to fit, and anonymous and minor NPCs shrink first.
- **Stable positions** *(proposed)*. Positions are generated when the player enters a location and stay stable for the whole visit. Moving to another location generates a new arrangement, while reopening Observer Mode, regenerating a reply or loading a save reproduces the same one. Positions are presentation only and do not represent physical coordinates.
- **Perception rules.** The view shows only what the player’s character can perceive: characters in this location, not those in transit or elsewhere, and nothing hidden inside containers.
- **Doors are the exits.** Each door shows its destination and travel time, a lock icon if locked, and whether the player holds the key.
- **Background figures.** Population appears as a number of anonymous figures matching the 0 to 10 level. Clicking one asks the narrator to generate that person, who then joins the roster as a nameless character. This keeps the rule that nameless characters exist only when called for.
- **Live overlays.** Speech flashes, activity icons, lines linking characters who are talking to each other (so the player can see NPC conversations and join them), an alert ring on wakeful agents, and arrivals walking in through doors.

### Selecting and interacting

- **Left click** opens an info panel for the selected item. A character shows portrait, name, current activity with time left, visible outfit and any relationship the player’s character has with them. An object shows a description and its state, such as locked. A background figure shows “unknown person”. Panels show only what the player’s character could know: no think blocks, inventories or schedules.
- **Right click** opens a floating menu of interaction buttons for that item.

| Target | Menu |
| --- | --- |
| Character | Talk, give item, ask to follow or dismiss, wake up (if asleep), join conversation, examine |
| Object | Use, open, take, unlock (with key), examine |
| Door | Go through, knock, unlock (with key) |
| Background figure | Talk to this person |
| Empty floor | Move here, do something here (free text) |

- The same tools back the buttons and the menus. The input bar’s buttons become shortcuts for self actions (eat, sleep, change outfit, use item), and targeted interactions live in the context menu.
- Selecting a token sets the Say target, and clicking a name in the feed highlights its token.
- Free text is always available, so the menus never limit what the player can try.

### Decisions and drafts in the feed

- **Decision cards** appear inline when the user must decide something: an agent whose schedule is due (stay or let go), a follow request, or an item request (give willingly, or let the narrator craft a stolen, dropped or forced version). The scene clock holds while a card waits for an answer *(proposed)*.
- **Editable drafts.** Narrator and agent text that the user may edit appears as a draft card with Send, Regenerate and Discard.
- **Always reachable.** An End conversation button, and Space to pause.

### Other screens

- **World and Observer Mode.** A node graph of the whole world with travel times, character dots, population shading and lock icons. Opening a location shows its top-down view at that scene’s local time. Observer Mode has a distinct frame color and badge, because it is outside the story. Clicking a character opens an inspector: activity log, think blocks, day timeline, weekly plan, readable tracker state, memory banks and appointments, plus a button to generate an image of the scene.
- **Inspector and debug.** The prompt inspector, a live call queue with priorities, a per-scene lag meter against the soft and critical limits, and a tokens-per-simulated-day meter.
- **Cards.** A library with import, a section-based editor and the magic wand diff.
- **Saves.** A branch tree of save states.
- **Settings.** A task-by-endpoint matrix for model assignment, plus speeds, cooldowns and lag limits.
- **Images.** A “visualize scene” button drops an image card into the feed that fills in when generation finishes.

### Accessibility

- The roster mirrors everything on the map as a list, so nothing depends on pointing at small tokens.
- Status never relies on color alone.
- Keyboard: Space pauses and Tab switches between Say and Do.
- Narrow windows collapse the side panels into drawers.

Panel sizes and visibility persist between sessions, and a compact mode gives a nearly full-width feed *(proposed)*.

### What this adds to the engine

- Each location gains a short description, a population schedule, a room outline and door placements, authored in the World Builder.
- No spot assignments are needed: the view positions tokens automatically.
- The population level sets how many background figures are shown.
- Locations and their connections come from the world map in the World Builder.

### Questions for discussion

1. Should moving within a location cost time? (Proposed: no. Navigation is free, while activities such as searching a room or opening a locked door take the time set by the tool or the narrator.)

## World Builder

A World Builder screen manages worlds, locations and maps. This section is a first draft for discussion, and nothing in it is decided yet.

### What it manages

- **World map.** A 2D grid containing one node per location. Connections between nodes carry the travel time (1 to 2 minutes between neighbors, longer for niche locations). Travel times can be derived from grid distance, with manual overrides *(proposed)*.
- **Location editor.** For each location: name, short description, access (public or private), lock settings and keys, an hourly population schedule from 0 to 10, a room outline, its important objects and its World NPCs (persistent service roles such as a bartender). The short description feeds the narrator’s scene descriptions *(proposed)*.
- **Door layouts.** Each door belongs to a connection to a neighboring node. The editor sets which wall and position the door sits on, its destination, whether it is locked and which key opens it.
- **World info lorebooks.** Entries of world knowledge (places, factions, history, rules) managed alongside the map and attached to the world, a location or a character.
- **Lorebook import.** A lorebook found on an imported card can be moved into the World Builder instead of staying in the hidden copy of the card *(proposed)*.
- **Validation** *(proposed)*. Checks for unreachable locations, doors without destinations, locked locations whose key exists nowhere, and gaps in population schedules.
- **Templates** *(proposed)*. Starter locations such as a cafeteria, a bar and a bedroom.

### Topology and travel times *(proposed)*

- The graph is authoritative: nodes are locations, edges are valid travel connections, and each edge stores its travel duration.
- Grid coordinates only place nodes visually. Grid distance can suggest an initial duration, which the user can always override.
- Edges need not follow the grid, so elevators, teleporters, secret passages and one-way exits are possible.
- Connection types set default durations: interior (bedroom to hallway), building (cafeteria to reception), outdoor (garden to parking lot), long-distance (town to a neighboring settlement) and special (teleporter or elevator). The 1 to 2 minute default suits compact buildings, and outdoor and long-distance types run longer.

### Editing during play *(proposed)*

- Worlds can be edited during a session, using versioned world revisions.
- New interactions use the latest revision. Interactions already underway finish against the revision they began with.
- Destructive changes, such as deleting an occupied location, require confirmation and list the affected characters, schedules and objects.

### LLM-assisted generation *(proposed)*

- An optional assistant turns a description (for example, a small campus with a cafeteria, library and courtyard) into a draft: location names and descriptions, connections, travel times, population schedules, room outlines, objects, door placements and suggested lorebook entries.
- The user reviews and accepts the draft. The LLM never modifies the live world directly, and the same validation and preview used by the card magic wand applies.
- It can also generate a single room from a description.

### Lorebook rules *(proposed)*

- Lore has three categories: world lore (characters with access to that knowledge), location lore (characters familiar with the location) and character lore (that character and the people they learned it from).
- Entries carry access rules: required knowledge tags, activation keywords and aliases, optional exclusions, priority, permanence, and source or provenance.
- An entry existing in the world database does not mean every character knows it. A classified entry is never inserted into a prompt just because a keyword matched.

### Questions for discussion

1. Which connection types ship by default, and with what durations?

## Modularity and content packages

Multiple independent worlds are a core feature, and development is modular so that community-made worlds and presets can be supported.

- **World packages.** A world is a self-contained package holding its settings, locations and map, layouts, World NPCs, characters, lorebooks and rules. It is kept separate from saves, so one world can have many save branches.
- **Presets** *(proposed)*. Reusable configuration, such as model assignments, clock settings and prompt templates, can be shared independently of worlds.
- **Sharing** *(proposed)*. Packages can be exported and imported as files, so the community can create and trade worlds and presets.
- **Versioning** *(proposed)*. A package declares a format version, so older packages can be migrated.
- **Separation of concerns.** The simulation core, the LLM adapters, the content schemas and the app shell are independent modules with clear interfaces, so each can be tested and replaced without touching the others.

## Open questions and build order

### Open questions and working defaults

1. **Autosave interval X:** real hours (working default), so crashes are covered whatever the simulation speed.
2. **Lag limits:** soft 5 and critical 15 simulated minutes (working defaults, both configurable).
3. **Critical lag behavior:** decided: the user’s clock stalls past the critical limit. The alternative, a catch-up mode that defers or coalesces nonessential events, stays available to revisit after testing.
4. **Group speaker selection:** the addressed character responds first, then the others by cooldown queue.
5. **Follow end conditions:** following is a persistent relationship. It ends when the user dismisses the character, the character asks to stop or refuses (for example at a restricted or dangerous location), or its condition becomes invalid. Sleep pauses following instead of ending it. A one-off invitation with an agreed destination or duration is a separate, temporary commitment.
6. **Monthly bank growth:** a yearly tier that records what mattered to the character, with raw logs staying searchable.
7. **Regeneration granularity:** per-reply quick snapshots, with regeneration creating a new branch. Checkpoints for every committed transaction can come later.
8. **Soft-reminder default:** on, and suppressed while following.
9. **Wakeful roaming:** stationary in the first release, with roaming added later as a schedule activity.
10. **User interface and World Builder:** first drafts are in their own sections. Still to settle there: the default connection types and durations, and confirming that moving within a location costs no time.

### Suggested build order

1. **Foundation: deterministic simulation core.** An independent package with no dependency on the desktop shell, the UI framework or any LLM provider. It holds the event log and SQLite persistence, world and location trackers, character trackers and inventory, movement, keys, locks and tool validation, a deterministic clock with seeded random numbers, and a mock LLM with automated tests.
2. **Basic playable simulation.** A minimal UI and feed, player movement and interactions, one or two named agents, simple schedules and appointments, a basic narrator and nameless characters, and no-LLM mode.
3. **Autonomous world.** Multiple agents and locations, local clocks and asynchronous scheduling, the call scheduler, wakeful reactions, interruptions and following.
4. **Memory and persistence.** Witness-based event logging with visibility rules, daily and weekly compaction, structured fact extraction, retrieval, autosaves, branching and regeneration.
5. **Content creation.** Card import, the character editor and magic wand, the World Builder, lorebooks and templates, and LLM-assisted generation.
6. **Advanced presentation.** The top-down scene view, Observer Mode, image generation and advanced debugging.

**First playable milestone.** Three characters and five locations with schedules, conversations, item transfers and basic memory, running both in no-LLM mode and against a real endpoint. It exercises most of the core assumptions before the rest of the system is built.

Suggested stack *(proposed)*: Tauri or Electron with TypeScript and SQLite, with the sim core as a standalone module.

### Behaviors still to specify *(proposed)*

- **Simultaneous events.** What is the authoritative order of events with identical timestamps? Proposal: a monotonically increasing sequence number in the event log.
- **Partial success.** Can several tools in one turn partially succeed, or must they commit together?
- **Unavailable agents.** What happens when an agent is unavailable, incapacitated or removed?
- **Knowledge.** Can information be forgotten, misremembered or deliberately concealed?
- **Relationships.** Can relationship changes be reversed or decay naturally?
- **Replay.** Are model responses preserved in saves for deterministic replay?
- **Branches.** Can two branches be merged?
- **World edits.** What happens to existing schedules when a location changes?
- **Deleted locations.** What happens to a persistent nameless character whose original location is deleted?

### Direction on later questions

These were answered at a high level. Details will be settled by testing once the build is playable.

- **Autonomy.** Character agents never deviate from their schedules unless interrupted. After an interruption they may readjust their schedule through a tool function, but they lean toward continuing it, unless the player is the one interrupting.
- **Relationships.** Not quantified. They stay LLM-driven, because numeric values would make them rigid.
- **Knowledge and deception.** Lying, misunderstandings, rumors and investigation should develop naturally. The omniscient narrator is a possible source of information leaks, so this is a testing priority.
- **World events.** Emergencies, festivals, conflicts and environmental changes can be events the user injects. To be tested once the build is playable.
- **Character development.** Evolving memory context is the natural source of change. Rewriting character definitions is on the table once testing starts.
- **User control.** Freezing a schedule, forcing an interaction and taking direct control of a character start as debug options (cheats).
- **Multiple worlds.** A core feature, built modularly so that community-made worlds and presets are supported (see Modularity and content packages).
