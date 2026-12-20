import { describe, it, expect } from 'vitest';
import { InMemoryPersistence } from './in-memory-persistence.js';
import { InMemoryBranchManager } from './in-memory-branch-manager.js';
import { SqliteStoreAdapter } from './sqlite-store-adapter.js';

describe('InMemoryPersistence', () => {
  it('stores and retrieves slots', () => {
    const store = new InMemoryPersistence();
    const slot = {
      id: 'test-1',
      name: 'Test Save',
      parentSlotId: null,
      createdAtIso: '2026-01-01T00:00:00.000Z',
      clockState: { simMinutes: 480, date: '2026-01-01', weekday: 'Monday' },
      prngState: { seed: 12345 },
      lastEventSeq: 10
    };
    store.saveSlot(slot);
    expect(store.loadSlot('test-1')).toEqual(slot);
    expect(store.loadSlot('nonexistent')).toBeUndefined();
  });

  it('stores and retrieves events', () => {
    const store = new InMemoryPersistence();
    const event = {
      seq: 1,
      type: 'move',
      actorId: 'player',
      locationId: 'hallway',
      timestamp: 480,
      summary: 'Player moved to hallway',
      participants: ['player'],
      witnesses: ['player'],
      visibility: 'public',
      importance: 'Trivial'
    };
    store.appendEvent(event);
    expect(store['events']).toHaveLength(1);
  });

  it('clears all state on reset', () => {
    const store = new InMemoryPersistence();
    store.saveSlot({ id: 's1', name: 'S1', parentSlotId: null, createdAtIso: '', clockState: { simMinutes: 0, date: '', weekday: '' }, prngState: { seed: 0 }, lastEventSeq: 0 });
    store.reset();
    expect(store.loadSlot('s1')).toBeUndefined();
  });
});

describe('InMemoryBranchManager', () => {
  it('creates and loads branches', () => {
    const manager = new InMemoryBranchManager();
    const branch = manager.createBranch('b1', 'Branch 1', null, {
      clockState: { simMinutes: 480, date: '2026-01-01', weekday: 'Monday' },
      prngState: { seed: 12345 },
      lastEventSeq: 10
    }, { clock: { simMinutes: 480 } });
    expect(branch.id).toBe('b1');
    const loaded = manager.loadBranch('b1', () => {});
    expect(loaded).toBeDefined();
    expect(loaded!.name).toBe('Branch 1');
  });

  it('creates quick snapshots', () => {
    const manager = new InMemoryBranchManager();
    const snap = manager.createQuickSnapshot('b1', {
      clockState: { simMinutes: 480, date: '2026-01-01', weekday: 'Monday' },
      prngState: { seed: 12345 },
      lastEventSeq: 10
    });
    expect(snap.id).toMatch(/^snap-/);
    expect(snap.parentSlotId).toBe('b1');
  });

  it('lists children by parent', () => {
    const manager = new InMemoryBranchManager();
    manager.createBranch('b1', 'B1', null, {
      clockState: { simMinutes: 480, date: '2026-01-01', weekday: 'Monday' },
      prngState: { seed: 12345 },
      lastEventSeq: 10
    });
    manager.createBranch('b2', 'B2', 'b1', {
      clockState: { simMinutes: 480, date: '2026-01-01', weekday: 'Monday' },
      prngState: { seed: 12345 },
      lastEventSeq: 10
    });
    const children = manager.getChildren('b1');
    expect(children).toHaveLength(1);
    expect(children[0].id).toBe('b2');
  });
});

describe('SqliteStoreAdapter', () => {
  it('delegates saveSlot and loadSlot to InMemoryPersistence', () => {
    const adapter = new SqliteStoreAdapter();
    const slot = {
      id: 'test-1',
      name: 'Test',
      parentSlotId: null,
      createdAtIso: '',
      clockState: { simMinutes: 0, date: '', weekday: '' },
      prngState: { seed: 0 },
      lastEventSeq: 0
    };
    adapter.saveSlot(slot);
    expect(adapter.loadSlot('test-1')).toEqual(slot);
  });
});
