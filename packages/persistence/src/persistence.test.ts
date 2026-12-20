import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from './sqlite-store.js';
import { parseAppointment } from '@rpg-sim/content-schemas';
import type { SimEvent } from '@rpg-sim/sim-core';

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
      store.saveRelationshipHistory({
        characterId: 'alice',
        targetId: 'bob',
        summary: 'Alice trusts Bob after the token trade.',
        sourceEventSeq: 1,
        simMinutes: 60
      });
      expect(store.loadRelationshipHistory()).toHaveLength(1);
      expect(store.loadRelationshipHistory()[0]?.summary).toContain('trusts');

      expect(store.prunePromptLogs(200)).toBe(1);
    } finally {
      store.close();
    }
  });

  it('keeps FTS5 external-content columns valid and filters before applying LIMIT', () => {
    const store = new SqliteStore(':memory:');
    try {
      const makeEvent = (
        seq: number,
        summary: string,
        participants: string[],
        witnesses: string[]
      ): SimEvent => ({
        seq,
        txId: `tx-${seq}`,
        simMinutes: seq,
        type: 'talk',
        locationId: 'cafe',
        participants,
        witnesses,
        visibility: 'public',
        importance: 'normal',
        summary,
        payload: {}
      });

      // The witnessed/participated match is the OLDEST row; newer noise follows it.
      store.appendEvent(makeEvent(1, 'bob remembers the espresso', ['alice', 'bob'], ['alice', 'bob']));
      store.appendEvent(makeEvent(2, 'espresso noise one', ['alice'], ['alice']));
      store.appendEvent(makeEvent(3, 'espresso noise two', ['alice'], ['alice']));
      store.appendEvent(makeEvent(4, 'espresso noise three', ['alice'], ['alice']));

      // FTS5 reads participants_text back from the content table for snippets.
      const handle = store as unknown as {
        db: { prepare: (sql: string) => { get: () => unknown } };
      };
      expect(() =>
        handle.db
          .prepare("SELECT snippet(events_fts, 2, '[', ']', '...', 10) AS s FROM events_fts WHERE events_fts MATCH 'alice'")
          .get()
      ).not.toThrow();

      // Witness/person filters are part of the SQL WHERE clause, before LIMIT.
      expect(store.searchEvents('espresso', { witnessId: 'bob', limit: 3 })).toHaveLength(1);
      expect(store.searchEvents('espresso', { personId: 'bob', limit: 3 })).toHaveLength(1);
      expect(store.searchEvents('espresso', { personId: 'clara', limit: 3 })).toHaveLength(0);
    } finally {
      store.close();
    }
  });

  it('migrates a legacy events table and backfills its search metadata', () => {
    const require = createRequire(import.meta.url);
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
    const dir = mkdtempSync(join(tmpdir(), 'rpg-persistence-migration-'));
    const file = join(dir, 'legacy.db');
    const legacy = new DatabaseSync(file);
    try {
      legacy.exec(`
        CREATE TABLE events (
          seq INTEGER PRIMARY KEY,
          tx_id TEXT NOT NULL,
          sim_minutes REAL NOT NULL,
          type TEXT NOT NULL,
          location_id TEXT NOT NULL,
          participants_json TEXT NOT NULL,
          witnesses_json TEXT NOT NULL,
          visibility TEXT NOT NULL,
          importance TEXT NOT NULL,
          summary TEXT NOT NULL,
          payload_json TEXT NOT NULL
        );
        INSERT INTO events VALUES (
          1, 'tx-legacy', 1, 'talk', 'cafe', '["alice"]', '["alice","bob"]',
          'public', 'normal', 'legacy espresso note', '{}'
        );
      `);
    } finally {
      legacy.close();
    }

    try {
      const store = new SqliteStore(file);
      try {
        expect(store.searchEvents('espresso', { witnessId: 'bob' })).toHaveLength(1);
        expect(store.searchEvents('espresso', { personId: 'bob' })).toHaveLength(0);
        expect(store.searchEvents('alice')).toHaveLength(1);
      } finally {
        store.close();
      }
    } finally {
      // Windows may keep the SQLite file handle briefly after close(); temp cleanup is best-effort.
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* leave the temp file for the OS to reclaim */
      }
    }
  });
});
