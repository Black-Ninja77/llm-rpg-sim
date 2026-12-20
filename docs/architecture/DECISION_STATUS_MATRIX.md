# Decision Status Matrix

Every requirement from `docs/design/ORIGINAL_DESIGN_DOC.md` categorized by status:
- **DECIDED** — Locked requirement. Implement faithfully; do not alter without explicit user instruction.
- **PROPOSED** — Working default. Implement as configurable or cleanly replaceable.
- **OPEN** — Unsettled / deferred. Use working default noted below and keep isolated for revision after playtesting.

| Area | Requirement | Status | Working Default / Notes | Phase |
| --- | --- | --- | --- | --- |
| Clock | Base speed 1 real sec = 1 sim min; 2x, 3x, 4x; pause button | DECIDED | Exact speeds | P1 |
| Clock | Player's scene is frontier clock & top priority | DECIDED | Never slowed by distant scenes | P3 |
| Clock | Local clocks per location; never rewind | DECIDED | Arrival = `max(depart+travel, destClock)` | P1/P3 |
| Clock | Speech with user costs 0 sim time; clock runs while typing | DECIDED | Optional auto-pause-on-focus (default OFF) | P2 |
| Clock | Call slowdown: 1 call = 0.5x scene speed; >1 = stop that scene | DECIDED | Configurable multiplier | P3 |
| Clock | Call timeouts trigger fallback | PROPOSED | Configurable timeout (e.g., 30s default) | P2 |
| Lag | Soft & critical lag limits | OPEN | Working defaults: **5** & **15** sim min, configurable | P3 |
| Lag | Critical lag behavior: stall player clock | DECIDED | Coalescing catch-up mode available to revisit | P3 |
| Lag | Coalesce nonessential events on persistent backlog | PROPOSED | Optional before critical limit | P3 |
| Travel | 1–2 min between adjacent locations; longer for niche | DECIDED | Graph edges authoritative | P1 |
| Access | Public (pop 1–10, 0 = private) & Private locations; locks + keys | DECIDED | Hourly schedule | P1 |
| Access | Entering locked door: agent retry w/ reason; player plain message | DECIDED | Capped retries → skip schedule item | P1 |
| Access | Knocking sends directed wake; forced entry ruled by narrator | DECIDED | — | P1/P2 |
| Items | Atomic same-location non-transit transfer | DECIDED | Ask player before taking player's item | P1/P3 |
| Schedules | Daily YAML/JSON schedule; zero-LLM execution | DECIDED | Validated + fallback (prev day → template) | P2 |
| Schedules | Weekly schedule as daily generation context | DECIDED | Less detailed than daily | P2 |
| Schedules | Soft plausibility warnings, revision cap, shared appointment priority | PROPOSED | Configurable rewrite cap/day | P2/P3 |
| Wakeful | Idle wakeful activity, reaction batching, filters, max 2/loc | DECIDED | Stationary in v1; roaming deferred | P3 |
| Narrator | All-seeing resolver; voices nameless; never writes named chars/player | DECIDED | Output filtered through witness filter | P2/P4 |
| Nameless | 3 categories: World NPC, Promoted, Ambient; never initiate | DECIDED | Pop ≤ 1 hides Promoted/Ambient only | P2 |
| Interactions | Player exemptions: no time cost, no cooldowns, no interrupt rules | DECIDED | World rules (locks/keys/narrator) still apply | P2 |
| Interactions | C2C speaker cooldown 3–5 sim min; 3+ cooldown queue | DECIDED | Addressed speaker first w/ player (PROPOSED) | P3 |
| Interactions | Player `end_conversation` cancels reply, keeps delivered text | DECIDED | Logs observed event, no reaction call | P3 |
| Interactions | Conversation roles (speaker/addressed/listener/observer/bystander) | PROPOSED | Feeds wake filters & batching | P3 |
| State | No hard numeric survival stats; no numeric relationship scores | DECIDED | Soft reminders (default ON, suppressed while following) | P1 |
| State | Qualitative motivations (goals, priorities, commitments, etc.) | PROPOSED | Optional structured block | P4 |
| State | Knowledge vs. beliefs vs. suspicions w/ provenance | PROPOSED | Later enhancement | P4+ |
| Memory | Tiers: Verbatim → Daily → Weekly → Monthly | DECIDED | Yearly tier hook proposed | P4 |
| Memory | Sleep-to-sleep day; ~12 sim-hr cooldown; commit-before-archive | DECIDED | Permanent raw logs + FTS5 retrieval | P4 |
| Memory | Character-voice summaries; validated source-citing extraction | PROPOSED | Separate relationship history table | P4 |
| Visibility | Core event visibility filter + importance tiers (Trivial–Critical) | PROPOSED | Treat as core invariant per architecture | P4 |
| Think/Tools | Private `think` block; keep last 1–2 in context w/ cap | DECIDED / PROPOSED | Cap length proposed | P3 |
| Output | Replies to user: think → validated tools → streamed prose | DECIDED | Background JSON / fallback protocol PROPOSED | P2/P3 |
| Tools | Interruption modes (`continue`, `force_finish`, `abort`, `merge`) | DECIDED | Concurrency tags & resource locks PROPOSED | P1 |
| Transactions | 3-phase commit (`proposal → validation → commit`), tracker versions | PROPOSED | Adopted in Phase 1 core for correctness | P1 |
| LLM | OpenAI-compatible; separate model slots; stable→volatile prompt order | DECIDED | Capability profiles & token estimates PROPOSED | P2 |
| Security | API keys in OS keychain; privacy notice for cloud endpoints | DECIDED | — | P6 |
| Reliability | Retry w/ reason, timeouts, no-LLM mode, generation ID guard | DECIDED / PROPOSED | Generation ID adopted as core invariant | P2/P3 |
| Cards | SillyTavern PNG/JSON import; keep hidden original + lorebook | DECIDED | Macros, user-control flagging, magic wand diff PROPOSED | P5 |
| Saves | Real-hour autosave + 5 AM/post-sleep; manual; branching; SQLite | DECIDED | Quick snapshots per reply PROPOSED | P4 |
| Observer | Outside story; distinct frame; think blocks toggleable | DECIDED / PROPOSED | Async image gen never holds clock | P6 |
| UI & Builder | Whole UI & World Builder sections are first-draft specs | OPEN | Implemented in Phases 2 & 5–6; easy to iterate | P2/P5/P6 |
| UI Q1 | Does moving within a location cost simulated time? | OPEN | Working default: **No** (free navigation) | P6 |
| Builder Q1 | Default connection types & travel durations | OPEN | Interior 1m, Building 2m, Outdoor 5m, Long-dist 30m, Special 1m | P5 |
| Follow | Follow end conditions | OPEN | Dismiss, refusal, invalid condition; sleep pauses | P3 |
| Later Specs | Same-timestamp ordering, partial tool success, replay, branch merge | OPEN | Monotonic `seq` used for tie-breaking | P1/P4 |
