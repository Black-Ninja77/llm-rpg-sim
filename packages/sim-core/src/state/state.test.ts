import { describe, it, expect } from 'vitest';
import { EventLog } from './event-log.js';
import { TrackerStore } from './tracker-store.js';

describe('T1-03 EventLog & TrackerStore', () => {
  it('appends events with monotonic sequence numbers and filters witnesses', () => {
    const log = new EventLog();
    const e1 = log.append({
      txId: 'tx-1',
      simMinutes: 10,
      type: 'talk',
      locationId: 'cafe',
      participants: ['alice', 'bob'],
      witnesses: ['alice', 'bob', 'clara'],
      visibility: 'public',
      importance: 'normal',
      summary: 'Alice greeted Bob.',
      payload: {}
    });
    const e2 = log.append({
      txId: 'tx-2',
      simMinutes: 12,
      type: 'secret',
      locationId: 'cafe',
      participants: ['alice'],
      witnesses: ['alice'],
      visibility: 'secret',
      importance: 'significant',
      summary: 'Alice hid a note.',
      payload: {}
    });

    expect(e1.seq).toBe(1);
    expect(e2.seq).toBe(2);
    expect(log.getWitnessedBy('clara')).toHaveLength(1);
    expect(log.getWitnessedBy('clara')[0]?.seq).toBe(1);
    // A secret is known to its author but never leaks to non-participants.
    expect(log.getWitnessedBy('alice')).toHaveLength(2);
    expect(log.getWitnessedBy('alice').some((e) => e.visibility === 'secret')).toBe(true);
    expect(log.getWitnessedBy('bob').some((e) => e.visibility === 'secret')).toBe(false);
  });

  it('archives ordinary events but always retains significant+ ones', () => {
    const log = new EventLog();
    const minor = log.append({
      txId: 't1', simMinutes: 1, type: 'wait', locationId: 'cafe',
      participants: ['alice'], witnesses: ['alice'], visibility: 'public',
      importance: 'trivial', summary: 'waited', payload: {}
    });
    const major = log.append({
      txId: 't2', simMinutes: 2, type: 'give_item', locationId: 'cafe',
      participants: ['alice', 'bob'], witnesses: ['alice', 'bob'], visibility: 'public',
      importance: 'significant', summary: 'gave a token', payload: {}
    });
    log.archive([minor.seq, major.seq]);
    expect(log.isArchived(minor.seq)).toBe(true);
    expect(log.isArchived(major.seq)).toBe(false);
    expect(log.getUnarchived().map((e) => e.seq)).toEqual([major.seq]);
  });

  it('prevents duplicate/invalid item transfers and checks tracker versions', () => {
    const store = new TrackerStore();
    store.setCharacter({
      characterId: 'alice',
      version: 1,
      locationId: 'cafe',
      outfit: 'jacket',
      inventory: [{ itemId: 'coin', quantity: 2 }],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    store.setCharacter({
      characterId: 'bob',
      version: 1,
      locationId: 'park',
      outfit: 'coat',
      inventory: [],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });

    // Different locations rejected
    expect(store.transferItem({ fromCharacterId: 'alice', toCharacterId: 'bob', itemId: 'coin', quantity: 1 }).ok).toBe(false);

    // Move bob to cafe
    store.moveCharacter('bob', 'cafe');

    // Stale version rejected
    expect(
      store.transferItem({
        fromCharacterId: 'alice',
        toCharacterId: 'bob',
        itemId: 'coin',
        quantity: 1,
        expectedFromVersion: 99
      }).ok
    ).toBe(false);

    // Valid transfer commits atomically
    expect(store.transferItem({ fromCharacterId: 'alice', toCharacterId: 'bob', itemId: 'coin', quantity: 1 }).ok).toBe(true);
    expect(store.getCharacter('alice')?.inventory[0]?.quantity).toBe(1);
    expect(store.getCharacter('bob')?.inventory[0]?.quantity).toBe(1);
    expect(store.getCharacter('alice')?.version).toBe(2);
    expect(store.getCharacter('bob')?.version).toBe(3);

    // Over-transfer rejected
    expect(store.transferItem({ fromCharacterId: 'alice', toCharacterId: 'bob', itemId: 'coin', quantity: 5 }).ok).toBe(false);
  });
});
