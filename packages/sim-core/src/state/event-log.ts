import { filterEventsForObserver, mustRetainEvent } from '../perception/visibility-filter.js';

export type EventVisibility = 'public' | 'private' | 'secret' | 'system';

export type ImportanceTier = 'trivial' | 'minor' | 'normal' | 'significant' | 'critical';

export interface SimEvent {
  seq: number;
  txId: string;
  simMinutes: number;
  type: string;
  locationId: string;
  participants: string[];
  witnesses: string[];
  visibility: EventVisibility;
  importance: ImportanceTier;
  summary: string;
  payload: Record<string, unknown>;
}

export type NewSimEvent = Omit<SimEvent, 'seq'>;

/**
 * Append-only event log with strictly monotonic sequence numbers.
 */
export class EventLog {
  private readonly events: SimEvent[] = [];
  private readonly archivedSeqs = new Set<number>();
  private nextSeq = 1;

  append(event: NewSimEvent): SimEvent {
    const recorded: SimEvent = {
      ...event,
      seq: this.nextSeq++,
      participants: [...event.participants],
      witnesses: [...event.witnesses],
      payload: structuredClone(event.payload)
    };
    this.events.push(recorded);
    return recorded;
  }

  getAll(): readonly SimEvent[] {
    return this.events;
  }

  getLastSeq(): number {
    return this.nextSeq - 1;
  }

  getWitnessedBy(characterId: string): SimEvent[] {
    return filterEventsForObserver(this.events, characterId);
  }

  /** Marks events as archived after a summary has committed. Retained tiers are never archived. */
  archive(seqs: number[]): void {
    for (const seq of seqs) {
      const event = this.events.find((e) => e.seq === seq);
      if (event && !mustRetainEvent(event)) this.archivedSeqs.add(seq);
    }
  }

  isArchived(seq: number): boolean {
    return this.archivedSeqs.has(seq);
  }

  getUnarchived(): SimEvent[] {
    return this.events.filter((e) => !this.archivedSeqs.has(e.seq));
  }

  getArchivedSeqs(): number[] {
    return [...this.archivedSeqs];
  }

  restore(events: SimEvent[], archivedSeqs: number[] = []): void {
    this.events.length = 0;
    this.archivedSeqs.clear();
    let maxSeq = 0;
    for (const e of events) {
      this.events.push(structuredClone(e));
      if (e.seq > maxSeq) maxSeq = e.seq;
    }
    for (const seq of archivedSeqs) this.archivedSeqs.add(seq);
    this.nextSeq = maxSeq + 1;
  }
}
