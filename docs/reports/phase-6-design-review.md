# Phase 6 Design Review

Reviewed against `.agent/playbooks/05-design-review-checklist.md`.

## Review Results

- **Package boundaries — pass.** The automated boundary suite passes; `sim-core` remains independent of app, Electron, and live LLM packages.
- **State mutation — pass with debug exception.** Player and debug interactions use the transaction pipeline. Explicit debug wake and character tracker edits are labeled debug actions.
- **Survival and relationship stats — pass.** No numeric hunger, thirst, energy, or relationship scores were introduced.
- **Think-block privacy — pass for current app data.** The player-facing feed and panels omit private thoughts and hidden inventory, keys, and schedules. Fixture thought records are unavailable.
- **Narrator and witness filtering — pass for the browser UI.** Live replies are only requested for a selected character in the current scene, and observer-only event records remain separate from player feed and tracker knowledge.
- **Clock behavior — pass.** Active calls slow or pause their scene, distant calls do not immediately affect the player frontier, and critical lag handling remains active.
- **Clock monotonicity — pass.** No implemented travel or scene-clock path rewinds time.
- **Stale LLM response handling — pass.** Live reply work checks generation identity before displaying results.
- **Prompt ordering — pass.** The UI uses the stable-to-volatile cache-ordered prompt builder.
- **Prompt log separation — pass.** Prompt inspector logs use a separate browser-local store and are not part of world saves.
- **No-LLM mode — pass.** Automated app and workspace tests use no-LLM mode; the UI exposes the fallback toggle.
- **API key handling — pass with browser limitation.** Desktop uses Electron `safeStorage`; browser mode keeps the key in memory only.
- **Original design document — not modified as part of this review.**

## Browser Scope

- The browser controller loads and runs date-matched fixture schedules with zero LLM calls. Diagnostics can freeze/resume a named character's schedule.
- Prompt logs have configurable 1, 7, or 30 day retention, include failed requests, and remain outside saves. The diagnostics queue exposes queued priority and active count, and its event timeline is filtered by scene with cause/consequence references.
- The browser build is the current user-facing runtime. Electron packaging is still configured; its previously observed host startup quirk is outside this browser review.
