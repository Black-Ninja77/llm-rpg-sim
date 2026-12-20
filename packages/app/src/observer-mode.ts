import type { EventLog, SimEvent, TrackerStore } from '@rpg-sim/sim-core';
import type { CharacterTracker } from '@rpg-sim/content-schemas';

export interface ObserverCharacterSnapshot {
  mode: 'observer_read_only';
  tracker: CharacterTracker;
  events: readonly SimEvent[];
}

/**
 * Strictly read-only Observer Mode inspector.
 * Viewing Observer Mode NEVER mutates the player's tracker or event log.
 */
export function inspectCharacterInObserverMode(
  characterId: string,
  trackers: TrackerStore,
  events: EventLog
): ObserverCharacterSnapshot | undefined {
  const tracker = trackers.getCharacter(characterId);
  if (!tracker) return undefined;
  return {
    mode: 'observer_read_only',
    tracker: structuredClone(tracker),
    events: events.getAll().map((e) => structuredClone(e))
  };
}
