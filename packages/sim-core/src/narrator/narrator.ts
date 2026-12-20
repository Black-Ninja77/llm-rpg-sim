import { filterEventsForObserver } from '../perception/visibility-filter.js';
import type { NamelessCharacter } from '../scheduler/schedule-runner.js';
import type { SimEvent } from '../state/event-log.js';

export interface NarratorContext {
  description: string;
  locationId: string;
  locationName: string;
  presentCharacterIds: string[];
  namelessCharacters: NamelessCharacter[];
  simMinutes: number;
}

export interface NarratorResolution {
  /** Narration shown to the player (outside the story knowledge of other characters). */
  narration: string;
  /** Summary committed as the witnessing event for this scene. */
  eventSummary: string;
  /** The narrator never proposes actions or dialogue for named characters or the player. */
  toolProposals: [];
  /** Characters whose perception filter admits the narration. */
  visibleTo: string[];
}

/**
 * Zero-LLM narrator contract (T2-02). Resolves free-text `Do` into scene
 * narration and nameless-character presence. It never writes dialogue or
 * decisions for named characters or the player, and every line is passed
 * through the centralized witness/visibility filter before it is emitted.
 */
export function resolveNarration(ctx: NarratorContext): NarratorResolution {
  const action = ctx.description.trim() || 'looks around';
  const namelessNames = ctx.namelessCharacters.map((npc) => `${npc.name} (${npc.role})`);
  const namelessText = namelessNames.length
    ? `${namelessNames.join(' and ')} ${namelessNames.length === 1 ? 'is' : 'are'} present.`
    : 'No background figures are present.';
  const namedText = ctx.presentCharacterIds.length
    ? `Also here: ${ctx.presentCharacterIds.join(', ')}.`
    : '';
  const narration = `${ctx.locationName}. ${namelessText} ${namedText} The action: ${action}.`;

  const candidate: SimEvent = {
    seq: 0,
    txId: 'narrator',
    simMinutes: ctx.simMinutes,
    type: 'narrate',
    locationId: ctx.locationId,
    participants: [],
    witnesses: [...ctx.presentCharacterIds],
    visibility: 'public',
    importance: 'minor',
    summary: narration,
    payload: {}
  };
  const visibleTo = ctx.presentCharacterIds.filter(
    (id) => filterEventsForObserver([candidate], id).length > 0
  );

  return {
    narration,
    eventSummary: `Narrator: ${narration}`,
    toolProposals: [],
    visibleTo
  };
}
