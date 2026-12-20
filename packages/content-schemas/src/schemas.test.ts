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
import { exportWorldPackageJson, importWorldPackageJson } from './package-io.js';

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

  it('round-trips world package export/import', () => {
    const world = parseWorldPackage(JSON.parse(readFileSync(resolve(fixturesDir, 'world.json'), 'utf8')));
    const json = exportWorldPackageJson(world);
    const restored = importWorldPackageJson(json);
    expect(restored.id).toBe(world.id);
    expect(restored.name).toBe(world.name);
    expect(restored.locations.length).toBe(world.locations.length);
    expect(restored.connections.length).toBe(world.connections.length);
    expect(restored.revision).toBe(world.revision);
  });

  it('round-trips shareable preset export/import', async () => {
    const { exportPresetJson, importPresetJson } = await import('./package-io.js');
    const preset = {
      formatVersion: '1.0.0',
      name: 'Test Preset',
      modelAssignments: { background: 'model-a', userChat: 'model-b' },
      baseSpeed: 2,
      autoPauseOnInput: true
    };
    const json = exportPresetJson(preset);
    const restored = importPresetJson(json);
    expect(restored.name).toBe(preset.name);
    expect(restored.baseSpeed).toBe(preset.baseSpeed);
    expect(restored.autoPauseOnInput).toBe(preset.autoPauseOnInput);
  });

  it('rejects malformed preset', async () => {
    const { importPresetJson } = await import('./package-io.js');
    expect(() => importPresetJson(JSON.stringify({ formatVersion: '1.0.0' }))).toThrow('Invalid preset');
    expect(() => importPresetJson(JSON.stringify({ name: 'Test' }))).toThrow('Invalid preset');
    expect(() => importPresetJson('not json')).toThrow();
  });

  it('round-trips world package with all fields', () => {
    const world = parseWorldPackage(JSON.parse(readFileSync(resolve(fixturesDir, 'world.json'), 'utf8')));
    const json = exportWorldPackageJson(world);
    const restored = importWorldPackageJson(json);
    // Verify nested structures survive round-trip
    expect(restored.formatVersion).toBe(world.formatVersion);
    expect(restored.description).toBe(world.description);
    expect(restored.settings.baseSpeed).toBe(world.settings.baseSpeed);
    expect(restored.locations[0].populationSchedule.length).toBe(24);
    expect(restored.locations[0].lock.isLocked).toBe(world.locations[0].lock.isLocked);
    expect(restored.connections[0].bidirectional).toBe(world.connections[0].bidirectional);
    expect(restored.connections[0].travelMinutes).toBe(world.connections[0].travelMinutes);
    // Lorebook round-trip
    if (world.lorebook && world.lorebook.length > 0) {
      expect(restored.lorebook!.length).toBe(world.lorebook!.length);
      expect(restored.lorebook![0].category).toBe(world.lorebook![0].category);
      expect(restored.lorebook![0].keywords).toEqual(world.lorebook![0].keywords);
    }
  });

  it('round-trips preset with all fields', async () => {
    const { exportPresetJson, importPresetJson } = await import('./package-io.js');
    const preset = {
      formatVersion: '2.0.0',
      name: 'Full Preset',
      modelAssignments: { background: 'gpt-4', userChat: 'claude-3', image: 'dall-e-3' },
      baseSpeed: 3,
      autoPauseOnInput: false
    };
    const json = exportPresetJson(preset);
    const restored = importPresetJson(json);
    expect(restored.formatVersion).toBe(preset.formatVersion);
    expect(restored.name).toBe(preset.name);
    expect(restored.modelAssignments).toEqual(preset.modelAssignments);
    expect(restored.baseSpeed).toBe(preset.baseSpeed);
    expect(restored.autoPauseOnInput).toBe(preset.autoPauseOnInput);
  });
});
