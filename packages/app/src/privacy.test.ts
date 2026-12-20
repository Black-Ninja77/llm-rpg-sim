import { describe, it, expect } from 'vitest';
import { buildPlayerFacingInfoPanel } from './info-panel.js';
import { inspectCharacterInObserverMode } from './observer-mode.js';
import { EventLog, TrackerStore } from '@rpg-sim/sim-core';

describe('T6-02 & T6-03 Info Panel & Observer Mode', () => {
  it('never leaks hidden inventory, keys, or schedules in player-facing info panel', () => {
    const panel = buildPlayerFacingInfoPanel(
      {
        characterId: 'alice',
        version: 1,
        locationId: 'cafe',
        outfit: 'blue coat',
        inventory: [{ itemId: 'secret-letter', quantity: 1 }],
        keys: ['vault-key'],
        status: 'awake',
        relationships: {},
        dailyRewriteCount: 0,
        scheduleOverrides: [{ secret: true }]
      },
      false
    ) as unknown as Record<string, unknown>;

    expect(panel['outfit']).toBe('blue coat');
    expect(panel['inventory']).toBeUndefined();
    expect(panel['keys']).toBeUndefined();
    expect(panel['scheduleOverrides']).toBeUndefined();

    const ambient = buildPlayerFacingInfoPanel(
      {
        characterId: 'amb-1',
        version: 0,
        locationId: 'cafe',
        outfit: 'hoodie',
        inventory: [],
        keys: [],
        status: 'awake',
        relationships: {},
        dailyRewriteCount: 0,
        scheduleOverrides: []
      },
      true
    );
    expect(ambient.label).toBe('unknown person');
  });

  it('keeps Observer Mode strictly read-only without mutating player state', () => {
    const trackers = new TrackerStore();
    const events = new EventLog();
    trackers.setCharacter({
      characterId: 'player',
      version: 0,
      locationId: 'cafe',
      outfit: 'casual',
      inventory: [],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    trackers.setCharacter({
      characterId: 'alice',
      version: 0,
      locationId: 'park',
      outfit: 'coat',
      inventory: [],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    events.append({
      txId: 't1',
      simMinutes: 10,
      type: 'secret',
      locationId: 'park',
      participants: ['alice'],
      witnesses: ['alice'],
      visibility: 'secret',
      importance: 'normal',
      summary: 'Alice thought about leaving.',
      payload: {}
    });

    const snap = inspectCharacterInObserverMode('alice', trackers, events);
    expect(snap?.mode).toBe('observer_read_only');
    expect(snap?.events).toHaveLength(1);
    expect(events.getWitnessedBy('player')).toHaveLength(0); // zero leak to player
    expect(trackers.getCharacter('player')?.version).toBe(0); // untouched
  });
});
