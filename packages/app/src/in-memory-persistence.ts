import type { SimEvent } from '@rpg-sim/sim-core';
import type { CharacterTracker, Appointment } from '@rpg-sim/content-schemas';
import type { RelationshipHistoryRecord } from '@rpg-sim/sim-core';
import type { SaveSlotRecord } from '@rpg-sim/persistence';

/**
 * In-memory persistence adapter for browser environments where
 * `node:sqlite` is unavailable. All data lives in memory and is
 * lost on page reload — suitable for development and testing.
 */
export class InMemoryPersistence {
  private events: SimEvent[] = [];
  private trackers = new Map<string, CharacterTracker>();
  private appointments: Appointment[] = [];
  private slots = new Map<string, SaveSlotRecord>();
  private relationshipHistory: RelationshipHistoryRecord[] = [];

  appendEvent(event: SimEvent): void {
    this.events.push(event);
  }

  saveTracker(tracker: CharacterTracker): void {
    this.trackers.set(tracker.characterId, tracker);
  }

  saveAppointment(appointment: Appointment): void {
    this.appointments.push(appointment);
  }

  saveSlot(slot: SaveSlotRecord): void {
    this.slots.set(slot.id, slot);
  }

  loadSlot(id: string): SaveSlotRecord | undefined {
    return this.slots.get(id);
  }

  saveRelationshipHistory(record: RelationshipHistoryRecord): void {
    this.relationshipHistory.push(record);
  }

  /** Reset all in-memory state (useful for testing). */
  reset(): void {
    this.events.length = 0;
    this.trackers.clear();
    this.appointments.length = 0;
    this.slots.clear();
    this.relationshipHistory.length = 0;
  }
}
