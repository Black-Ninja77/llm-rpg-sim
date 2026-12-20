import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseWorldPackage } from '@rpg-sim/content-schemas';
import {
  SeededRng,
  SimClock,
  WorldGraph,
  TrackerStore,
  EventLog,
  ToolRegistry,
  TurnTransactionPipeline
} from '@rpg-sim/sim-core';
import { SqliteStore } from '@rpg-sim/persistence';
import { MockLlmClient } from '@rpg-sim/llm-adapters';

describe('T1-06 Phase 1 Integration', () => {
  it('runs 3 agents through moves, item transfer, locked door check, and SQLite persistence', async () => {
    const worldJson = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../fixtures/first-playable-world/world.json'), 'utf8')
    );
    const worldDef = parseWorldPackage(worldJson);
    const firstLoc = worldDef.locations[0]!.id;
    const secondLoc = worldDef.locations[1]!.id;

    const rng = new SeededRng(2026);
    const clock = new SimClock({ startDate: '2026-12-20', simMinutes: 480 }); // 08:00
    const world = new WorldGraph(worldDef.locations, worldDef.connections);
    const trackers = new TrackerStore();
    const events = new EventLog();
    const tools = new ToolRegistry();
    const pipeline = new TurnTransactionPipeline({ tools, world, trackers, events });
    const mockLlm = new MockLlmClient();

    for (const loc of worldDef.locations) {
      trackers.setLocation({
        locationId: loc.id,
        occupants: [],
        objectStates: {},
        population: loc.populationSchedule[8] ?? 0,
        isLocked: loc.lock.isLocked
      });
    }

    const charIds = ['alice', 'bob', 'clara'];
    for (const id of charIds) {
      trackers.setCharacter({
        characterId: id,
        version: 0,
        locationId: firstLoc,
        outfit: 'everyday',
        inventory: id === 'alice' ? [{ itemId: 'token', quantity: 1 }] : [],
        keys: [],
        status: 'awake',
        relationships: {},
        dailyRewriteCount: 0,
        scheduleOverrides: []
      });
      const loc = trackers.getLocation(firstLoc)!;
      loc.occupants.push(id);
      trackers.setLocation(loc);
    }

    // 1. Alice gives token to Bob in same location
    const transfer = pipeline.execute({
      txId: 'tx-give',
      idempotencyKey: 'give-1',
      actorId: 'alice',
      tool: 'give_item',
      args: { toCharacterId: 'bob', itemId: 'token', quantity: 1 },
      simMinutes: clock.getSimMinutes()
    });
    expect(transfer.status).toBe('committed');
    expect(trackers.getCharacter('alice')?.inventory).toHaveLength(0);
    expect(trackers.getCharacter('bob')?.inventory[0]?.itemId).toBe('token');

    // 2. Mock LLM generates a dialogue event
    const reply = await mockLlm.generate({
      characterId: 'bob',
      prompt: 'Alice just gave you a token.',
      simMinutes: clock.getSimMinutes()
    });
    expect(reply.text).toContain('Mock bob');
    expect(mockLlm.getCallCount()).toBe(1);

    // 3. Respect locked door on a private test destination
    const conn = world.findConnection(firstLoc, secondLoc);
    if (conn) {
      world.setLocationLocked(secondLoc, true);
      const lockedMove = pipeline.execute({
        txId: 'tx-locked',
        idempotencyKey: 'move-locked-1',
        actorId: 'clara',
        tool: 'move',
        args: { toLocationId: secondLoc },
        simMinutes: clock.getSimMinutes()
      });
      expect(lockedMove.status).toBe('rejected');
    }

    // 4. Persist to SQLite and verify round-trip
    const db = new SqliteStore(':memory:');
    try {
      for (const e of events.getAll()) {
        db.appendEvent(e);
      }
      for (const t of trackers.getAllCharacters()) {
        db.saveTracker(t);
      }
      db.saveSlot({
        id: 'phase1-end',
        name: 'Phase 1 End',
        parentSlotId: null,
        createdAtIso: '2026-12-20T08:00:00Z',
        clockState: clock.getState(),
        prngState: rng.getState(),
        lastEventSeq: events.getLastSeq()
      });

      expect(db.getAllEvents()).toHaveLength(events.getAll().length);
      expect(db.loadAllTrackers()).toHaveLength(3);
      expect(db.loadSlot('phase1-end')?.lastEventSeq).toBe(events.getLastSeq());
    } finally {
      db.close();
    }
  });
});
