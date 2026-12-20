import { describe, it, expect } from 'vitest';
import { InteractionCoordinator } from './interaction.js';

describe('T3-04 InteractionCoordinator', () => {
  it('cancels in-flight turns on interruption and end_conversation', () => {
    const coord = new InteractionCoordinator();
    coord.beginTurn('alice', 'gen-1');
    expect(coord.isCancelled('gen-1')).toBe(false);
    expect(coord.interrupt('alice', 'abort')).toBe(true);
    expect(coord.isCancelled('gen-1')).toBe(true);
    expect(coord.hasActiveTurn('alice')).toBe(false);

    coord.beginTurn('bob', 'gen-2');
    expect(coord.endConversation('bob')).toEqual(['gen-2']);
    expect(coord.isCancelled('gen-2')).toBe(true);
  });

  it('keeps only the last two bounded think blocks', () => {
    const coord = new InteractionCoordinator({ thinkLimit: 2, maxThinkChars: 5 });
    coord.recordThink('alice', 'first thought');
    coord.recordThink('alice', 'second thought');
    coord.recordThink('alice', 'third thought');
    expect(coord.getThinkHistory('alice')).toEqual(['secon', 'third']);
  });

  it('manages decision cards, schedule rewrites, speaker queue and follow states', () => {
    const coord = new InteractionCoordinator({ dailyRewriteCap: 1 });
    coord.raiseDecision({
      id: 'due-1',
      kind: 'schedule_due',
      characterId: 'alice',
      summary: 'Schedule due: leave?',
      options: ['stay', 'leave']
    });
    expect(coord.getPendingDecisions()).toHaveLength(1);
    expect(coord.resolveDecision('due-1', 'stay')).toBe(true);
    expect(coord.getPendingDecisions()).toHaveLength(0);

    expect(coord.requestScheduleRewrite('alice', '2026-12-21')).toBe(true);
    expect(coord.requestScheduleRewrite('alice', '2026-12-21')).toBe(false);

    coord.enqueueSpeaker('alice', 10);
    expect(coord.nextSpeaker(['alice', 'bob'], 12, 4)).toBe('bob');
    expect(coord.nextSpeaker(['alice', 'bob'], 12, 4, 'alice')).toBe('alice');

    coord.setFollow('alice', 'following');
    coord.pauseFollowForSleep('alice');
    expect(coord.getFollowState('alice')).toBe('paused');
    coord.setFollow('alice', 'following');
    expect(coord.endFollow('alice', 'dismiss')).toBe(true);
    expect(coord.getFollowState('alice')).toBe('ended');
  });
});
