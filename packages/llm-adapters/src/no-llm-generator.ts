export interface NoLlmContext {
  characterName: string;
  locationName: string;
  userInput?: string;
  timeLabel: string;
}

/**
 * Procedural no-LLM generator (zero network calls).
 * Used as both a failsafe fallback and a deterministic offline play mode.
 */
export function generateNoLlmReply(ctx: NoLlmContext): string {
  if (ctx.userInput && ctx.userInput.trim().length > 0) {
    return `${ctx.characterName} nods thoughtfully in ${ctx.locationName} (${ctx.timeLabel}) and responds to "${ctx.userInput.trim()}".`;
  }
  return `${ctx.characterName} goes about their routine in ${ctx.locationName} (${ctx.timeLabel}).`;
}
