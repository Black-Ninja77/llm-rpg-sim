export interface WakeFilter {
  wakeOnPlayerArrival?: boolean;
  keywords?: string[];
  relationshipTags?: string[];
}

export interface WakeCandidateEvent {
  id: string;
  locationId: string;
  isPlayerArrival?: boolean;
  text: string;
  actorTags?: string[];
}

/**
 * Manages wakeful agents per location (default max 2, arrival-order priority)
 * and batches matching events into one reaction window.
 */
export class WakefulManager {
  private readonly maxPerLocation: number;
  private readonly wakefulByLocation = new Map<string, string[]>();
  private readonly filters = new Map<string, WakeFilter>();
  private readonly batchedEvents = new Map<string, WakeCandidateEvent[]>();

  constructor(maxPerLocation = 2) {
    this.maxPerLocation = Math.max(1, maxPerLocation);
  }

  setFilter(characterId: string, filter: WakeFilter): void {
    this.filters.set(characterId, filter);
  }

  /** Characters with an explicit wake filter (default is ignore). */
  getFilteredCharacterIds(): string[] {
    return [...this.filters.keys()];
  }

  /** Attempts to mark an agent as wakeful in a location (capped by maxPerLocation). */
  enterWakeful(locationId: string, characterId: string): boolean {
    const list = this.wakefulByLocation.get(locationId) ?? [];
    if (list.includes(characterId)) return true;
    if (list.length >= this.maxPerLocation) return false;
    list.push(characterId);
    this.wakefulByLocation.set(locationId, list);
    return true;
  }

  leaveWakeful(locationId: string, characterId: string): void {
    const list = this.wakefulByLocation.get(locationId);
    if (!list) return;
    this.wakefulByLocation.set(
      locationId,
      list.filter((id) => id !== characterId)
    );
  }

  /** Evaluates whether an event wakes a specific character; if so, batches it. */
  evaluateEvent(characterId: string, event: WakeCandidateEvent): boolean {
    const filter = this.filters.get(characterId);
    if (!filter) return false; // default ignore

    const lower = event.text.toLowerCase();
    const matched =
      Boolean(filter.wakeOnPlayerArrival && event.isPlayerArrival) ||
      Boolean(filter.keywords?.some((kw) => lower.includes(kw.toLowerCase()))) ||
      Boolean(filter.relationshipTags?.some((tag) => event.actorTags?.includes(tag)));

    if (!matched) return false;

    const batch = this.batchedEvents.get(characterId) ?? [];
    batch.push(event);
    this.batchedEvents.set(characterId, batch);
    return true;
  }

  flushBatch(characterId: string): WakeCandidateEvent[] {
    const batch = this.batchedEvents.get(characterId) ?? [];
    this.batchedEvents.delete(characterId);
    return batch;
  }
}
