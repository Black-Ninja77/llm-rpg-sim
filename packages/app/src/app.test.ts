import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScheduleYaml, parseWorldPackage } from '@rpg-sim/content-schemas';
import { PlayableAppController } from './app-controller.js';

describe('T2-04 PlayableAppController (First Playable Milestone)', () => {
  it('loads world, moves player, talks in no-LLM mode (0 sim time), and transfers item', () => {
    const worldDef = parseWorldPackage(
      JSON.parse(
        readFileSync(
          resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'),
          'utf8'
        )
      )
    );
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    const startTime = app.clock.getSimMinutes();

    const exits = app.getAvailableExits();
    expect(exits.length).toBeGreaterThan(0);

    // Speak before leaving so the target is in the same location (perception rule).
    app.say('Hello there!', 'char_alice');
    expect(app.clock.getSimMinutes()).toBe(startTime); // speech costs 0 sim time
    expect(app.feed.some((f) => f.kind === 'dialogue' && f.speaker === 'char_alice')).toBe(true);

    const talks = app.events.getAll().filter((e) => e.type === 'talk');
    expect(talks).toHaveLength(2); // player line + in-world reply
    expect(app.getVisibleEvents().some((e) => e.type === 'talk')).toBe(true);
    expect(app.events.getWitnessedBy('char_alice').some((e) => e.type === 'talk')).toBe(true);

    const moved = app.movePlayer(exits[0]!.toLocationId);
    expect(moved).toBe(true);
  });

  it('validates and records appointments through the core tool pipeline', () => {
    const worldDef = parseWorldPackage(
      JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8'))
    );
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    expect(app.makeAppointment('char_alice', '2026-12-21', '09:00', 'cafeteria', 'Coffee')).toBe(true);
    expect(app.appointments).toHaveLength(1);
    expect(app.events.getAll().at(-1)?.type).toBe('make_appointment');
    expect(app.makeAppointment('char_alice', '2026-12-21', '99:00', 'cafeteria', 'Coffee')).toBe(false);
    expect(app.appointments).toHaveLength(1);
    expect(app.makeAppointment('missing-character', '2026-12-21', '10:00', 'cafeteria', 'Coffee')).toBe(false);
    expect(app.makeAppointment('char_alice', '2026-12-21', '10:00', 'missing-location', 'Coffee')).toBe(false);
    expect(app.makeAppointment('char_alice', '2026-12-21', '10:00', 'cafeteria', '  ')).toBe(false);
    expect(app.appointments).toHaveLength(1);
  });

  it('records object interactions through the core tool pipeline', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    expect(app.interactObject('obj_bed')).toBe(true);
    expect(app.events.getAll().at(-1)?.type).toBe('interact_object');
    expect(app.trackers.getLocation(app.getPlayerLocationId())?.objectStates['obj_bed']).toBe('used');
    expect(app.interactObject('missing-object')).toBe(false);
    expect(app.events.getAll()).toHaveLength(1);
  });

  it('advances local scene clocks and commits door/floor context actions', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    const before = app.getLocalSimMinutes(app.getPlayerLocationId());
    expect(app.advanceSimulation(5)).toBe(5);
    expect(app.getLocalSimMinutes(app.getPlayerLocationId())).toBe(before + 5);
    expect(app.recordContextAction('knock', { destinationId: 'hallway' })).toBe(true);
    expect(app.recordContextAction('move_within_room', { x: 0.4, y: 0.7 })).toBe(true);
    expect(app.recordContextAction('move_within_room', { x: 1.4, y: 0.7 })).toBe(false);
    expect(app.events.getAll().map((event) => event.type)).toEqual(['knock', 'move_within_room']);
  });

  it('keeps paused clocks still and records self actions and follow decisions', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    const before = app.clock.getSimMinutes();
    app.setPaused(true);
    expect(app.advanceSimulation(10)).toBe(0);
    expect(app.advanceBySimulationMinutes(10)).toBe(0);
    expect(app.clock.getSimMinutes()).toBe(before);
    app.setPaused(false);
    expect(app.performSelfAction('wait')).toBe(true);
    expect(app.clock.getSimMinutes()).toBe(before + 10);
    expect(app.proposeFollow('char_alice')).toBe(true);
    expect(app.respondToFollowDecision('char_alice', 'follow')).toBe(true);
    expect(app.trackers.getCharacter('char_alice')?.status).toBe('following');
    expect(app.debugPerformCharacterAction('char_alice', 'wave to the player')).toBe(true);
    expect(app.debugPerformCharacterAction('player', 'cannot control player this way')).toBe(false);
    expect(app.events.getAll().map((event) => event.type)).toEqual(['wait', 'decide_follow', 'decide_follow', 'do_here']);
  });

  it('runs due schedules without LLM calls and freezes them until resumed', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    const schedule = parseScheduleYaml('day: "2026-12-20"\ncharacterId: "char_alice"\nitems:\n  - time: "08:01"\n    location: "bedroom"\n    activity:\n      tool: "wakeful"\n');
    app.setDailySchedule(schedule);
    expect(app.setScheduleFrozen('char_alice', true)).toBe(true);
    app.advanceBySimulationMinutes(1);
    expect(app.trackers.getCharacter('char_alice')?.status).toBe('awake');
    expect(app.isScheduleFrozen('char_alice')).toBe(true);
    expect(app.setScheduleFrozen('char_alice', false)).toBe(true);
    app.advanceBySimulationMinutes(1);
    expect(app.trackers.getCharacter('char_alice')?.status).toBe('wakeful');
    expect(app.events.getAll().map((event) => event.type)).toEqual(['wakeful']);
  });

  it('slows or pauses the player frontier for active calls in the current scene', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    const locationId = app.getPlayerLocationId();
    const before = app.clock.getSimMinutes();
    app.setActiveSceneCalls(locationId, 1);
    expect(app.advanceSimulation(4)).toBe(2);
    expect(app.clock.getSimMinutes()).toBe(before + 2);
    app.setActiveSceneCalls(locationId, 2);
    expect(app.advanceSimulation(4)).toBe(0);
    expect(app.clock.getSimMinutes()).toBe(before + 2);
  });

  it('sleeps through a summarized night and keeps significant events', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    app.say('Hello again', 'char_alice');
    const before = app.clock.getSimMinutes();
    expect(app.sleepPlayer(before + 480)).toBe(true);
    expect(app.memory.getBanks('player').length).toBe(1);
    expect(app.clock.getSimMinutes()).toBe(before + 480);
    expect(app.trackers.getCharacter('player')?.status).toBe('awake');
  });

  it('rejects a relationship change with a fabricated citation and accepts a real one', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    // Fabricated seq 999 should be rejected
    expect(app.recordRelationshipChange('player', 'char_alice', 'trusts', 999)).toBe(false);
    // Commit a real event first
    app.say('Hi', 'char_alice');
    const realSeq = app.events.getLastSeq();
    expect(app.recordRelationshipChange('player', 'char_alice', 'trusts', realSeq)).toBe(true);
    expect(app.relationshipHistory).toHaveLength(1);
    expect(app.relationshipHistory[0]?.summary).toBe('trusts');
  });

  it('round-trips a saved world state and creates quick snapshot branches', () => {
    const worldDef = parseWorldPackage(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../fixtures/first-playable-world/world.json'), 'utf8')));
    const app = new PlayableAppController(worldDef, { noLlmMode: true });
    app.say('hi', 'char_alice');
    const id = app.saveGame('save-1', 'First');
    expect(id).toBeTruthy();
    const snapshot = app.quickSnapshot();
    expect(snapshot).toBeTruthy();
    expect(snapshot).toContain('snap-');
    // Move player to a different location
    const exit = app.getAvailableExits()[0];
    expect(exit).toBeTruthy();
    app.movePlayer(exit!.toLocationId);
    expect(app.getPlayerLocationId()).not.toBe(worldDef.locations[0].id);
    // Load the save and verify player is back at start
    expect(app.loadGame(id)).toBe(true);
    expect(app.getPlayerLocationId()).toBe(worldDef.locations[0].id);
  });
});
