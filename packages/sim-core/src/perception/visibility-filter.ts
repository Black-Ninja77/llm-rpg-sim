import type { ImportanceTier, SimEvent } from '../state/event-log.js';

const RETAINED_TIERS = new Set<ImportanceTier>(['significant', 'critical']);

/**
 * Centralized perception & witness filter subsystem.
 * Guarantees zero perception leaks: agents only see events they witnessed or participated in,
 * never secret events, never distant-room events, and never system/think blocks.
 */
export function filterEventsForObserver(events: readonly SimEvent[], observerId: string): SimEvent[] {
  return events.filter((e) => {
    // Secrets are visible only to their participants (so an author can recall
    // and cite its own secret); system/think events are never witnessed.
    if (e.visibility === 'system') return false;
    if (e.visibility === 'secret') return e.participants.includes(observerId);
    return e.witnesses.includes(observerId) || e.participants.includes(observerId);
  });
}

/**
 * Returns true if the event importance tier must be retained during compaction/archival.
 */
export function mustRetainEvent(event: SimEvent): boolean {
  return RETAINED_TIERS.has(event.importance);
}
