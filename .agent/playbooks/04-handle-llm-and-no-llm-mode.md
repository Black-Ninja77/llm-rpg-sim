# Playbook 04 — LLM Integration & No-LLM Mode

Whenever implementing or modifying prompts, adapters, queues, or fallbacks:

1. **Prompt cache ordering is mandatory:**
   1. Character card (most stable)
   2. Memory banks (monthly → weekly → daily)
   3. Today's verbatim witnessed log (append-only)
   4. Time, location, tracker JSON, soft reminders, current event (most volatile)
2. **Never bypass the adapter layer.** Simulation logic consumes `NormalizedAgentTurn`, never vendor-specific JSON shapes.
3. **Output contracts:**
   - User replies: private `think` block → validated tool calls → streamed in-character prose (only after tool commit).
   - Background decisions: structured JSON (or fallback delimited protocol if endpoint profile lacks structured output/tool calling).
4. **Generation ID check:** Capture `generationId` before calling the model; reject commit if ID no longer matches current interaction.
5. **Timeouts & retries:** Always pass an `AbortSignal` with timeout. Retry failed validation/malformed output with the exact reason; on cap exhaustion, trigger programmatic fallback.
6. **Log every prompt & response** to the Prompt Inspector store (excluded from saves).
7. **Always test in no-LLM mode** so the app can never wedge even with zero network or API key.
