import type { CharacterTracker } from '@rpg-sim/content-schemas';

export interface PlayerFacingCharacterInfo {
  id: string;
  label: string;
  outfit: string;
  status: CharacterTracker['status'];
  actions: string[];
}

/**
 * Builds a strictly perception-filtered info panel for left-click inspection.
 * NEVER exposes think blocks, hidden inventories, keys, or agent schedules.
 */
export function buildPlayerFacingInfoPanel(
  tracker: CharacterTracker,
  isAmbient: boolean
): PlayerFacingCharacterInfo {
  if (isAmbient) {
    return {
      id: tracker.characterId,
      label: 'unknown person',
      outfit: tracker.outfit,
      status: tracker.status,
      actions: ['talk', 'observe']
    };
  }
  return {
    id: tracker.characterId,
    label: tracker.characterId,
    outfit: tracker.outfit,
    status: tracker.status,
    actions: ['talk', 'give_item', 'make_appointment', 'decide_follow']
  };
}
