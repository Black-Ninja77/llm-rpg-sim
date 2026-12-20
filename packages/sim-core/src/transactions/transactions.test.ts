import { describe, it, expect } from 'vitest';
import { ToolRegistry } from '../tools/registry.js';
import { WorldGraph } from '../world/world-graph.js';
import { TrackerStore } from '../state/tracker-store.js';
import { EventLog } from '../state/event-log.js';
import { TurnTransactionPipeline } from './pipeline.js';

describe('T1-04 ToolRegistry & TurnTransactionPipeline', () => {
  it('allows compatible concurrent tools and rejects conflicting resource locks', () => {
    const registry = new ToolRegistry();
    expect(registry.canRunConcurrently('eat', 'talk')).toBe(true);
    expect(registry.canRunConcurrently('eat', 'change_outfit')).toBe(false);
  });

  it('enforces idempotency and leaves trackers untouched on failed validation', () => {
    const tools = new ToolRegistry();
    const world = new WorldGraph(
      [
        {
          id: 'lobby',
          name: 'Lobby',
          access: 'public',
          populationSchedule: Array(24).fill(1),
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
      [
        {
          id: 'e1',
          fromLocationId: 'lobby',
          toLocationId: 'vault',
          bidirectional: true,
          type: 'interior',
          travelMinutes: 2
        }
      ]
    );
    const trackers = new TrackerStore();
    trackers.setLocation({ locationId: 'lobby', occupants: ['alice'], objectStates: {}, population: 1, isLocked: false });
    trackers.setLocation({ locationId: 'vault', occupants: [], objectStates: {}, population: 0, isLocked: true });
    trackers.setCharacter({
      characterId: 'alice',
      version: 1,
      locationId: 'lobby',
      outfit: 'casual',
      inventory: [],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    const events = new EventLog();
    const pipeline = new TurnTransactionPipeline({ tools, world, trackers, events });

    // Locked move rejected, state untouched
    const denied = pipeline.execute({
      txId: 'tx-1',
      idempotencyKey: 'k-1',
      actorId: 'alice',
      tool: 'move',
      args: { toLocationId: 'vault' },
      simMinutes: 10
    });
    expect(denied.status).toBe('rejected');
    expect(trackers.getCharacter('alice')?.locationId).toBe('lobby');
    expect(events.getAll()).toHaveLength(0);

    // Valid talk committed
    const ok = pipeline.execute({
      txId: 'tx-2',
      idempotencyKey: 'k-2',
      actorId: 'alice',
      tool: 'talk',
      args: { text: 'Hello' },
      simMinutes: 11
    });
    expect(ok.status).toBe('committed');
    expect(events.getAll()).toHaveLength(1);

    // Duplicate idempotency key is a no-op
    const dup = pipeline.execute({
      txId: 'tx-2-retry',
      idempotencyKey: 'k-2',
      actorId: 'alice',
      tool: 'talk',
      args: { text: 'Hello' },
      simMinutes: 11
    });
    expect(dup.status).toBe('duplicate');
    expect(events.getAll()).toHaveLength(1);
  });

  it('claims an idempotency key even when the first proposal is rejected', () => {
    const tools = new ToolRegistry();
    const world = new WorldGraph(
      [
        {
          id: 'lobby',
          name: 'Lobby',
          access: 'public',
          populationSchedule: Array(24).fill(1),
          lock: { isLocked: false, allowedKeyIds: [] },
          objects: []
        },
        {
          id: 'vault',
          name: 'Vault',
          access: 'private',
          populationSchedule: Array(24).fill(0),
          lock: { isLocked: true, allowedKeyIds: [] },
          objects: []
        }
      ],
      [
        {
          id: 'e1',
          fromLocationId: 'lobby',
          toLocationId: 'vault',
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
      locationId: 'lobby',
      outfit: 'casual',
      inventory: [],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    const events = new EventLog();
    const pipeline = new TurnTransactionPipeline({ tools, world, trackers, events });
    const proposal = {
      idempotencyKey: 'one-shot-key',
      actorId: 'alice',
      tool: 'move',
      args: { toLocationId: 'vault' },
      simMinutes: 1
    };

    expect(pipeline.execute({ ...proposal, txId: 'tx-a' }).status).toBe('rejected');
    world.setLocationLocked('vault', false);
    const retry = pipeline.execute({ ...proposal, txId: 'tx-b' });
    expect(retry.status).toBe('duplicate');
    expect(retry.reason).toContain('locked');
    expect(trackers.getCharacter('alice')?.locationId).toBe('lobby');
    expect(events.getAll()).toHaveLength(0);
  });
});
