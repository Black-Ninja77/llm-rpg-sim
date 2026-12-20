import { describe, it, expect } from 'vitest';
import { WorldGraph } from '../world/world-graph.js';
import { ToolRegistry } from '../tools/registry.js';
import {
  validateDailySchedule,
  resolveScheduleWithFallback,
  revalidateScheduleAfterKeyChange
} from './schedule-validator.js';

describe('T2-01 Schedule validator & fallback chain', () => {
  const world = new WorldGraph(
    [
      {
        id: 'home',
        name: 'Home',
        access: 'private',
        populationSchedule: Array(24).fill(0),
        lock: { isLocked: false, allowedKeyIds: [] },
        objects: []
      },
      {
        id: 'vault',
        name: 'Vault',
        access: 'private',
        populationSchedule: Array(24).fill(0),
        lock: { isLocked: true, allowedKeyIds: ['vault-key'] },
        objects: []
      }
    ],
    []
  );
  const tools = new ToolRegistry();

  it('rejects locked location without key and out-of-order times', () => {
    const res = validateDailySchedule(
      {
        day: '2026-12-20',
        characterId: 'alice',
        items: [
          { time: '10:00', location: 'vault', activity: { tool: 'wait', args: {} } },
          { time: '09:00', location: 'home', activity: { tool: 'sleep', args: {} } }
        ]
      },
      { world, tools, ownedKeys: [], startLocationId: 'home' }
    );
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.code)).toContain('locked_no_key');
    expect(res.errors.map((e) => e.code)).toContain('time_order');
  });

  it('falls back to generic template when primary and previous day are invalid', () => {
    const bad = {
      day: '2026-12-20',
      characterId: 'alice',
      items: [{ time: '08:00', location: 'nonexistent', activity: { tool: 'wait', args: {} } }]
    };
    const resolved = resolveScheduleWithFallback('2026-12-20', 'alice', 'home', [bad, undefined], {
      world,
      tools,
      ownedKeys: []
    });
    expect(resolved.source).toBe('generic_template');
    expect(resolved.validation.valid).toBe(true);
  });

  it('flags infeasible travel time and a key lost after transfer', () => {
    const connected = new WorldGraph(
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
          lock: { isLocked: true, allowedKeyIds: ['study-key'] },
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
          travelMinutes: 10
        }
      ]
    );
    const schedule = {
      day: '2026-12-21',
      characterId: 'alice',
      items: [
        { time: '10:00', location: 'study', activity: { tool: 'wait', args: {} } },
        { time: '10:05', location: 'home', activity: { tool: 'wait', args: {} } }
      ]
    };
    const validation = validateDailySchedule(schedule, {
      world: connected,
      tools,
      ownedKeys: ['study-key'],
      startLocationId: 'home'
    });
    expect(validation.errors.map((e) => e.code)).toContain('travel_time');

    const revalidated = revalidateScheduleAfterKeyChange(schedule, {
      world: connected,
      tools,
      ownedKeys: [],
      previousOwnedKeys: ['study-key'],
      startLocationId: 'home'
    });
    expect(revalidated.errors.map((e) => e.code)).toContain('key_lost');
  });
});
