import type { SaveSlotRecord } from '@rpg-sim/persistence';

/**
 * In-memory branch manager for browser environments.
 * Mirrors the persistence package's BranchManager but works
 * entirely in memory without SQLite.
 */
export class InMemoryBranchManager {
  private readonly nodes = new Map<string, SaveSlotRecord>();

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
    const slot = this.nodes.get(id);
    if (!slot) return undefined;
    onInvalidateInFlight();
    return slot;
  }

  getChildren(parentSlotId: string): SaveSlotRecord[] {
    return [...this.nodes.values()].filter((s) => s.parentSlotId === parentSlotId);
  }
}
