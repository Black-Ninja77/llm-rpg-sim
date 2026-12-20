# Playbook 05 — Design Review Checklist

Run this audit at the end of every phase (especially Phase 2 First Playable Milestone and Phase 6).

- [ ] `packages/sim-core` has zero imports from UI, React, Electron, or live LLM providers.
- [ ] All state mutations go through sanctioned writers (tool calls, engine, validated sleep extraction, manual edits).
- [ ] Zero hard numeric hunger/thirst/energy stats; zero numeric relationship scores.
- [ ] Think blocks never appear in witnessed logs, agent prompts of other characters, or the player's Scene Feed.
- [ ] Narrator output always passes through the witness/visibility filter and never speaks for named characters or the player.
- [ ] Player's scene clock is never slowed by distant API calls.
- [ ] Clocks never rewind on arrival or scene catch-up.
- [ ] Stale responses from cancelled/interrupted/pre-load requests are discarded by generation ID.
- [ ] Prompt cache ordering is strictly stable → volatile.
- [ ] Prompt inspector logs are excluded from save files.
- [ ] App runs end-to-end with no LLM configured (no-LLM mode).
- [ ] API keys are never stored in plain text or committed files.
- [ ] `docs/design/ORIGINAL_DESIGN_DOC.md` is unmodified.
