import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  parseWorldPackage,
  parseScheduleYaml,
  parseAppointment,
  parseCharacterTracker,
  parseEndpointProfile
} from './index.js';

const fixturesDir = resolve(import.meta.dirname, '../../../fixtures/first-playable-world');

describe('@rpg-sim/content-schemas', () => {
  it('validates fixtures/first-playable-world/world.json', () => {
    const raw = JSON.parse(readFileSync(resolve(fixturesDir, 'world.json'), 'utf8'));
    const world = parseWorldPackage(raw);
    expect(world.locations.length).toBeGreaterThanOrEqual(5);
    expect(world.characters.length).toBeGreaterThanOrEqual(3);
  });

  it('validates all 3 YAML schedules in fixtures/first-playable-world/schedules/', () => {
    for (const file of ['alice-daily.yaml', 'bob-daily.yaml', 'clara-daily.yaml']) {
      const yamlText = readFileSync(resolve(fixturesDir, 'schedules', file), 'utf8');
      const schedule = parseScheduleYaml(yamlText);
      expect(schedule.items.length).toBeGreaterThan(0);
    }
  });

  it('rejects malformed world package and schedule', () => {
    expect(() => parseWorldPackage({ name: 'Broken' })).toThrow();
    expect(() => parseScheduleYaml('day: not-a-date\nitems: []')).toThrow();
  });

  it('validates appointment, tracker, and endpoint profile', () => {
    expect(
      parseAppointment({
        id: 'appt-1',
        date: '2026-12-20',
        time: '14:30',
        locationId: 'cafe',
        participantIds: ['alice', 'bob'],
        note: 'Coffee chat',
        status: 'scheduled'
      }).priority
    ).toBe(3);

    expect(
      parseCharacterTracker({
        characterId: 'alice',
        version: 1,
        locationId: 'cafe',
        outfit: 'casual jacket',
        inventory: [{ itemId: 'mug', quantity: 1 }],
        keys: ['room-a-key'],
        status: 'awake',
        relationships: { bob: { summary: 'Friendly coworker', tags: ['coworker'] } }
      }).dailyRewriteCount
    ).toBe(0);

    expect(
      parseEndpointProfile({
        id: 'local',
        name: 'Local Mock',
        baseUrl: 'http://localhost:1234/v1',
        model: 'mock-model',
        maxConcurrentRequests: 2,
        timeoutMs: 15000,
        maxRetries: 1,
        capabilities: {
          toolCalling: 'supported',
          parallelToolCalls: 'unsupported',
          streaming: 'supported',
          structuredOutput: 'supported',
          cancellation: 'supported',
          usageReporting: 'untested',
          multimodal: 'unsupported'
        },
        fallbackProtocol: 'schema_json'
      }).model
    ).toBe('mock-model');
  });
});
