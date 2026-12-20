import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScheduleYaml, parseWorldPackage } from '@rpg-sim/content-schemas';
import {
  EventLog,
  SimClock,
  ToolRegistry,
  TrackerStore,
  TurnTransactionPipeline,
  WorldGraph,
  ZeroLlmScheduleRunner
} from '@rpg-sim/sim-core';
import { MockLlmClient } from '@rpg-sim/llm-adapters';

const fixtureDir = resolve(import.meta.dirname, '../fixtures/first-playable-world');

describe('T2-02 Full zero-LLM simulated day', () => {
  it('runs the three fixture agents through a full day with zero LLM calls', () => {
    const worldDef = parseWorldPackage(
      JSON.parse(readFileSync(resolve(fixtureDir, 'world.json'), 'utf8'))
    );
    const clock = new SimClock({ startDate: '2026-12-21', simMinutes: 0 });
    const world = new WorldGraph(worldDef.locations, worldDef.connections);
    const trackers = new TrackerStore();
    const events = new EventLog();
    const pipeline = new TurnTransactionPipeline({
      tools: new ToolRegistry(),
      world,
      trackers,
      events
    });
    const runner = new ZeroLlmScheduleRunner();
    runner.setMaxRetries(1);
    const llm = new MockLlmClient();

    const startLoc = worldDef.locations[0]!.id;
    for (const loc of worldDef.locations) {
      trackers.setLocation({
        locationId: loc.id,
        occupants: [],
        objectStates: {},
        population: loc.populationSchedule[8] ?? 0,
        isLocked: loc.lock.isLocked
      });
    }
    for (const rawChar of worldDef.characters) {
      const characterId = String(rawChar['id']);
      trackers.setCharacter({
        characterId,
        version: 0,
        locationId: startLoc,
        outfit: 'everyday',
        inventory: [],
        keys: (rawChar['keys'] as string[] | undefined) ?? [],
        status: 'awake',
        relationships: {},
        dailyRewriteCount: 0,
        scheduleOverrides: []
      });
      const state = trackers.getLocation(startLoc)!;
      state.occupants.push(characterId);
      trackers.setLocation(state);
    }

    for (const file of ['alice-daily.yaml', 'bob-daily.yaml', 'clara-daily.yaml']) {
      const schedule = parseScheduleYaml(
        readFileSync(resolve(fixtureDir, 'schedules', file), 'utf8')
      );
      runner.setSchedule(schedule.characterId!, schedule);
    }

    for (let minute = 0; minute <= 1440; minute += 15) {
      runner.tick(clock.format().date, minute, pipeline, trackers);
    }

    expect(llm.getCallCount()).toBe(0);
    const types = events.getAll().map((event) => event.type);
    for (const expected of ['change_outfit', 'move', 'eat', 'wakeful', 'sleep']) {
      expect(types, `expected a ${expected} event during the simulated day`).toContain(expected);
    }
    expect(events.getAll().some((e) => e.summary.includes('cafeteria'))).toBe(true);
    expect(trackers.getCharacter('char_alice')?.outfit).toBe('uniform');
    expect(trackers.getCharacter('char_alice')?.status).toBe('asleep');
  });
});
