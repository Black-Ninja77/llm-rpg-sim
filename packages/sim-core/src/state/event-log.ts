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
    return this.events.filter(
      (e) =>
        e.visibility !== 'secret' &&
        (e.witnesses.includes(characterId) || e.participants.includes(characterId))
    );
  }

  restore(events: SimEvent[]): void {
    this.events.length = 0;
    let maxSeq = 0;
    for (const e of events) {
      this.events.push(structuredClone(e));
      if (e.seq > maxSeq) maxSeq = e.seq;
    }
    this.nextSeq = maxSeq + 1;
  }
}
