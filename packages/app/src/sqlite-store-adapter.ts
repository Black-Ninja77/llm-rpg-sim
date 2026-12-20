import type { SaveSlotRecord } from '@rpg-sim/persistence';
import type { RelationshipHistoryRecord } from '@rpg-sim/sim-core';
import { InMemoryPersistence } from './in-memory-persistence.js';

/**
 * Thin adapter that wraps InMemoryPersistence to satisfy the
 * SqliteStore interface expected by BranchManager.
 * This allows BranchManager to work in browser environments
 * where node:sqlite is unavailable.
 */
export class SqliteStoreAdapter {
  private readonly store: InMemoryPersistence;

  constructor() {
    this.store = new InMemoryPersistence();
  }

  saveSlot(slot: SaveSlotRecord): void {
    this.store.saveSlot(slot);
  }

  loadSlot(id: string): SaveSlotRecord | undefined {
    return this.store.loadSlot(id);
  }

  /** Delegate other persistence calls to the underlying InMemoryPersistence. */
  appendEvent(event: import('@rpg-sim/sim-core').SimEvent): void {
    this.store.appendEvent(event);
  }

  saveTracker(tracker: import('@rpg-sim/content-schemas').CharacterTracker): void {
    this.store.saveTracker(tracker);
  }

  saveAppointment(appointment: import('@rpg-sim/content-schemas').Appointment): void {
    this.store.saveAppointment(appointment);
  }

  saveRelationshipHistory(record: RelationshipHistoryRecord): void {
    this.store.saveRelationshipHistory(record);
  }
}
