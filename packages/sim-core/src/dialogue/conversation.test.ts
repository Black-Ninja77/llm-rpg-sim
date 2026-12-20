import { describe, it, expect } from 'vitest';
import { ConversationCoordinator, stripThinkBlocks } from './conversation.js';

describe('T3-04 ConversationCoordinator & stripThinkBlocks', () => {
  it('strips private think blocks from public text', () => {
    const out = stripThinkBlocks('<think>Secret plan</think>Hello there!');
    expect(out.publicText).toBe('Hello there!');
    expect(out.thinkText).toBe('Secret plan');
  });

  it('enforces agent cooldowns while exempting player and prioritizing addressed speaker', () => {
    const coord = new ConversationCoordinator(4);
    coord.recordSpoke('alice', 10);
    expect(coord.canSpeak('alice', 12)).toBe(false);
    expect(coord.canSpeak('alice', 14)).toBe(true);
    expect(coord.canSpeak('player', 12, { isPlayer: true })).toBe(true);
    expect(coord.pickNextSpeaker(['alice', 'bob'], 12, 'alice')).toBe('alice');
    expect(coord.pickNextSpeaker(['alice', 'bob'], 12)).toBe('bob');
  });
});
