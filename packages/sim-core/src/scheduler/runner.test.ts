import { describe, it, expect } from 'vitest';
import { NamelessRoster, ZeroLlmScheduleRunner } from './schedule-runner.js';
import { WorldGraph } from '../world/world-graph.js';
import { ToolRegistry } from '../tools/registry.js';
import { TrackerStore } from '../state/tracker-store.js';
import { EventLog } from '../state/event-log.js';
import { TurnTransactionPipeline } from '../transactions/pipeline.js';

describe('T2-02 NamelessRoster', () => {
  it('keeps world_npc visible when population drops to 0 while hiding ambient/promoted', () => {
    const roster = new NamelessRoster();
    roster.register({ id: 'bar-1', name: 'Sam', role: 'Bartender', locationId: 'bar', category: 'world_npc' });
    roster.register({ id: 'amb-1', name: 'Patron', role: 'Guest', locationId: 'bar', category: 'ambient' });
    roster.register({ id: 'pro-1', name: 'Regular', role: 'Musician', locationId: 'bar', category: 'promoted' });

    expect(roster.getVisibleAtLocation('bar', 5)).toHaveLength(3);
    const empty = roster.getVisibleAtLocation('bar', 0);
    expect(empty).toHaveLength(1);
    expect(empty[0]?.id).toBe('bar-1');
  });

  it('retries a blocked scheduled move and skips only after the retry cap', () => {
    const world = new WorldGraph(
      [
        {
          id: 'home',
          name: 'Home',
          access: 'public',
          populationSchedule: Array(24).fill(1),
          lock: { isLocked: false, allowedKeyIds: [] },
          objects: []
        },
        {
          id: 'study',
          name: 'Study',
          access: 'private',
          populationSchedule: Array(24).fill(0),
          lock: { isLocked: true, allowedKeyIds: [] },
          objects: []
        }
      ],
      [
        {
          id: 'edge',
          fromLocationId: 'home',
          toLocationId: 'study',
          bidirectional: true,
          type: 'interior',
          travelMinutes: 1
        }
      ]
    );
    const trackers = new TrackerStore();
    trackers.setCharacter({
      characterId: 'alice',
      version: 0,
      locationId: 'home',
      outfit: 'casual',
      inventory: [],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    const pipeline = new TurnTransactionPipeline({
      tools: new ToolRegistry(),
      world,
      trackers,
      events: new EventLog()
    });
    const runner = new ZeroLlmScheduleRunner();
    runner.setMaxRetries(1);
    runner.setSchedule('alice', {
      day: '2026-12-21',
      characterId: 'alice',
      items: [{ time: '09:00', location: 'study', activity: { tool: 'wait', args: {} } }]
    });

    const blocked = runner.tick('2026-12-21', 540, pipeline, trackers);
    expect(blocked.some((r) => r.status === 'rejected')).toBe(true);
    expect(runner.tick('2026-12-21', 541, pipeline, trackers).some((r) => r.status === 'rejected')).toBe(true);
    // After the cap the item is skipped, so no further proposals are emitted.
    expect(runner.tick('2026-12-21', 542, pipeline, trackers)).toHaveLength(0);

    world.setLocationLocked('study', false);
    const runner2 = new ZeroLlmScheduleRunner();
    runner2.setMaxRetries(1);
    runner2.setSchedule('alice', {
      day: '2026-12-21',
      characterId: 'alice',
      items: [{ time: '09:00', location: 'study', activity: { tool: 'wait', args: {} } }]
    });
    const results = runner2.tick('2026-12-21', 540, pipeline, trackers);
    expect(results.some((r) => r.status === 'committed')).toBe(true);
    expect(trackers.getCharacter('alice')?.locationId).toBe('study');
  });
});
