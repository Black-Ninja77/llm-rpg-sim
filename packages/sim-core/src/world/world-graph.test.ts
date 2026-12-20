import { describe, it, expect } from 'vitest';
import { WorldGraph } from './world-graph.js';

const testLocations = [
  {
    id: 'lobby',
    name: 'Lobby',
    access: 'public' as const,
    populationSchedule: Array(24).fill(2),
    lock: { isLocked: false, allowedKeyIds: [] },
    objects: []
  },
  {
    id: 'office',
    name: 'Office',
    access: 'private' as const,
    populationSchedule: Array(24).fill(0),
    lock: { isLocked: true, allowedKeyIds: ['office-key'] },
    objects: []
  }
];

const testConnections = [
  {
    id: 'c1',
    fromLocationId: 'lobby',
    toLocationId: 'office',
    bidirectional: true,
    type: 'interior' as const,
    travelMinutes: 3
  }
];

describe('T1-02 WorldGraph', () => {
  it('blocks entering a locked room without key and returns alternatives for agents', () => {
    const graph = new WorldGraph(testLocations, testConnections);
    const agentDenied = graph.canEnter('lobby', 'office', []);
    expect(agentDenied.allowed).toBe(false);
    expect(agentDenied.alternatives).toEqual(['knock', 'wait', 'choose_other_route']);

    const playerDenied = graph.canEnter('lobby', 'office', [], { isPlayer: true });
    expect(playerDenied.allowed).toBe(false);
    expect(playerDenied.reason).toContain('locked');
    expect(playerDenied.alternatives).toBeUndefined();

    const allowed = graph.canEnter('lobby', 'office', ['office-key']);
    expect(allowed.allowed).toBe(true);
  });

  it('never rewinds arrival time behind destination clock', () => {
    const graph = new WorldGraph(testLocations, testConnections);
    const arrival = graph.scheduleArrival('alice', 'lobby', 'office', 10, 20);
    expect(arrival.arrivalSimMinutes).toBe(20);
    expect(graph.flushArrivals(19)).toHaveLength(0);
    expect(graph.flushArrivals(20)).toHaveLength(1);
  });
});
