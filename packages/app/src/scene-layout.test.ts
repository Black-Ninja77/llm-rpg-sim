import { describe, it, expect } from 'vitest';
import { computeDeterministicSceneLayout } from './scene-layout.js';

describe('T6-01 Deterministic Scene Layout', () => {
  it('reproduces exact token positions and excludes hidden/distant/in-transit entities', () => {
    const entities = [
      { id: 'player', label: 'You', role: 'player' as const, locationId: 'cafe' },
      { id: 'alice', label: 'Alice', role: 'named_agent' as const, locationId: 'cafe' },
      { id: 'npc1', label: 'Patron', role: 'ambient' as const, locationId: 'cafe' },
      { id: 'bob', label: 'Bob', role: 'named_agent' as const, locationId: 'park' },
      { id: 'clara', label: 'Clara', role: 'named_agent' as const, locationId: 'cafe', inTransit: true },
      { id: 'ghost', label: 'Hidden', role: 'ambient' as const, locationId: 'cafe', hidden: true }
    ];

    const run1 = computeDeterministicSceneLayout('cafe', 400, 300, 999, entities);
    const run2 = computeDeterministicSceneLayout('cafe', 400, 300, 999, [...entities].reverse());

    expect(run1).toEqual(run2);
    expect(run1.map((t) => t.id)).toEqual(['alice', 'npc1', 'player']);
    expect(run1.find((t) => t.id === 'player')?.zone).toBe('center');
    expect(run1.find((t) => t.id === 'npc1')?.zone).toBe('edge');
  });

  it('places a crowded cast and room objects without overlapping or changing on reload', () => {
    const entities = [
      ...Array.from({ length: 5 }, (_, i) => ({ id: `agent-${i}`, label: `Agent ${i}`, role: 'named_agent' as const, locationId: 'room' })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `crowd-${i}`, label: 'Unknown person', role: 'ambient' as const, locationId: 'room' })),
      ...Array.from({ length: 8 }, (_, i) => ({ id: `object-${i}`, label: `Object ${i}`, role: 'object' as const, locationId: 'room' }))
    ];
    const first = computeDeterministicSceneLayout('room', 640, 240, 7, entities);
    expect(computeDeterministicSceneLayout('room', 640, 240, 7, [...entities].reverse())).toEqual(first);
    for (let i = 0; i < first.length; i += 1) {
      for (let j = i + 1; j < first.length; j += 1) {
        expect(Math.hypot(first[i]!.x - first[j]!.x, first[i]!.y - first[j]!.y)).toBeGreaterThanOrEqual(22);
      }
    }
  });
});
