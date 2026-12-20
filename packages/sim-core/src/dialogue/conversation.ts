export interface ThinkBlockHistory {
  privateThoughts: string[];
}

export interface DecisionCard {
  id: string;
  kind: 'schedule_due' | 'item_take_request' | 'editable_draft';
  characterId: string;
  summary: string;
  options: string[];
  draftText?: string;
}

/**
 * Strips `<think>...</think>` blocks from text so private reasoning
 * is NEVER recorded as a witnessed event or shown in the player feed.
 */
export function stripThinkBlocks(raw: string): { publicText: string; thinkText: string } {
  const thoughts: string[] = [];
  const publicText = raw
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner: string) => {
      thoughts.push(inner.trim());
      return '';
    })
    .trim();
  return { publicText, thinkText: thoughts.join('\n').trim() };
}

/**
 * Manages C2C speaker cooldowns (3-5 sim min) and keeps addressed speakers first
 * when the player is present.
 */
export class ConversationCoordinator {
  private readonly lastSpokeAt = new Map<string, number>();
  private readonly cooldownMinutes: number;

  constructor(cooldownMinutes = 4) {
    this.cooldownMinutes = cooldownMinutes;
  }

  canSpeak(characterId: string, simMinutes: number, options?: { isPlayer?: boolean }): boolean {
    if (options?.isPlayer) return true; // player is exempt from agent cooldowns
    const last = this.lastSpokeAt.get(characterId);
    if (last === undefined) return true;
    return simMinutes - last >= this.cooldownMinutes;
  }

  recordSpoke(characterId: string, simMinutes: number): void {
    this.lastSpokeAt.set(characterId, simMinutes);
  }

  pickNextSpeaker(
    candidates: string[],
    simMinutes: number,
    addressedId?: string
  ): string | undefined {
    if (addressedId && candidates.includes(addressedId)) {
      return addressedId;
    }
    return candidates.find((id) => this.canSpeak(id, simMinutes));
  }
}
