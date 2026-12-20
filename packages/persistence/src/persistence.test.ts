import { describe, it, expect } from 'vitest';
import { SqliteStore } from './sqlite-store.js';
import { parseAppointment } from '@rpg-sim/content-schemas';

describe('T1-05 SqliteStore', () => {
  it('round-trips save slots, trackers, events, and searches via FTS5', () => {
    const store = new SqliteStore(':memory:');
    try {
      store.saveTracker({
        characterId: 'alice',
        version: 2,
        locationId: 'cafe',
        outfit: 'coat',
        inventory: [{ itemId: 'coffee', quantity: 1 }],
        keys: ['room-a'],
        status: 'awake',
        relationships: {},
        dailyRewriteCount: 0,
        scheduleOverrides: []
      });

      store.appendEvent({
        seq: 1,
        txId: 'tx-1',
        simMinutes: 60,
        type: 'talk',
        locationId: 'cafe',
        participants: ['alice', 'bob'],
        witnesses: ['alice', 'bob'],
        visibility: 'public',
        importance: 'normal',
        summary: 'Alice handed Bob a warm espresso at the cafe.',
        payload: {}
      });
      store.appendEvent({
        seq: 2,
        txId: 'tx-2',
        simMinutes: 75,
        type: 'move',
        locationId: 'park',
        participants: ['clara'],
        witnesses: ['clara'],
        visibility: 'public',
        importance: 'minor',
        summary: 'Clara strolled through the quiet park.',
        payload: {}
      });

      store.saveSlot({
        id: 'slot-1',
        name: 'Morning',
        parentSlotId: null,
        createdAtIso: '2026-12-20T08:00:00Z',
        clockState: { simMinutes: 75, startDate: '2026-12-20', paused: false, speed: 1 },
        prngState: { seed: 12345 },
        lastEventSeq: 2
      });

      expect(store.loadAllTrackers()).toHaveLength(1);
      expect(store.loadSlot('slot-1')?.clockState.simMinutes).toBe(75);
      expect(store.searchEvents('espresso', { witnessId: 'bob' })).toHaveLength(1);
      expect(store.searchEvents('espresso', { witnessId: 'clara' })).toHaveLength(0);
      const appointment = parseAppointment({ id: 'apt-1', date: '2026-12-21', time: '09:00', locationId: 'cafe', participantIds: ['alice', 'bob'], note: 'Coffee', status: 'scheduled' });
      store.saveAppointment(appointment);
      expect(store.loadAppointments()).toEqual([appointment]);

      store.logPrompt({
        simMinutes: 60,
        endpointId: 'mock',
        model: 'mock-1',
        prompt: 'hello',
        response: 'hi',
        createdAtMs: 100
      });
      expect(store.prunePromptLogs(200)).toBe(1);
    } finally {
      store.close();
    }
  });
});
