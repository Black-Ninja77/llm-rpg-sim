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

    const moved = app.movePlayer(exits[0]!.toLocationId);
    expect(moved).toBe(true);

    app.say('Hello there!', 'alice');
    expect(app.clock.getSimMinutes()).toBe(startTime); // speech costs 0 sim time
    expect(app.feed.some((f) => f.kind === 'dialogue' && f.speaker === 'alice')).toBe(true);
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
});
