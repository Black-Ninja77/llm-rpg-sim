import type { SaveSlotRecord, SqliteStore } from './sqlite-store.js';

/**
 * Manages save branching trees and per-reply quick snapshots without mutating original timelines.
 * Loading a save invalidates any in-flight generation IDs via the provided callback.
 */
export class BranchManager {
  private readonly nodes = new Map<string, SaveSlotRecord>();

  constructor(private readonly store: SqliteStore) {}

  createBranch(
    id: string,
    name: string,
    parentSlotId: string | null,
    state: Pick<SaveSlotRecord, 'clockState' | 'prngState' | 'lastEventSeq'>,
    fullState?: unknown
  ): SaveSlotRecord {
    const slot: SaveSlotRecord = {
      id,
      name,
      parentSlotId,
      createdAtIso: new Date().toISOString(),
      clockState: structuredClone(state.clockState),
      prngState: structuredClone(state.prngState),
      lastEventSeq: state.lastEventSeq,
      stateJson: fullState === undefined ? undefined : JSON.stringify(fullState)
    };
    this.nodes.set(id, slot);
    this.store.saveSlot(slot);
    return slot;
  }

  /** Creates a quick snapshot before a user interaction for single-reply regeneration. */
  createQuickSnapshot(
    parentSlotId: string | null,
    state: Pick<SaveSlotRecord, 'clockState' | 'prngState' | 'lastEventSeq'>,
    fullState?: unknown
  ): SaveSlotRecord {
    const id = `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return this.createBranch(id, `Quick Snapshot`, parentSlotId, state, fullState);
  }

  loadBranch(id: string, onInvalidateInFlight: () => void): SaveSlotRecord | undefined {
    const slot = this.nodes.get(id) ?? this.store.loadSlot(id);
    if (!slot) return undefined;
    onInvalidateInFlight();
    return slot;
  }

  getChildren(parentSlotId: string): SaveSlotRecord[] {
    return [...this.nodes.values()].filter((s) => s.parentSlotId === parentSlotId);
  }
}
