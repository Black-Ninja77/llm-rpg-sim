import { describe, it, expect } from 'vitest';
import { filterEventsForObserver, mustRetainEvent } from './visibility-filter.js';
import type { SimEvent } from '../state/event-log.js';

describe('T4-01 Visibility filter & importance retention', () => {
  const events: SimEvent[] = [
    {
      seq: 1,
      txId: 't1',
      simMinutes: 10,
      type: 'talk',
      locationId: 'roomA',
      participants: ['alice', 'bob'],
      witnesses: ['alice', 'bob'],
      visibility: 'public',
      importance: 'normal',
      summary: 'Chat in roomA',
      payload: {}
    },
    {
      seq: 2,
      txId: 't2',
      simMinutes: 12,
      type: 'secret',
      locationId: 'roomA',
      participants: ['alice'],
      witnesses: ['alice'],
      visibility: 'secret',
      importance: 'critical',
      summary: 'Hidden diary entry',
      payload: {}
    }
  ];

  it('prevents Room B agent from seeing Room A or secrets of others', () => {
    expect(filterEventsForObserver(events, 'clara')).toHaveLength(0);
    expect(filterEventsForObserver(events, 'bob')).toHaveLength(1);
    // The author can recall its own secret; it never leaks to non-participants.
    expect(filterEventsForObserver(events, 'alice')).toHaveLength(2);
    expect(filterEventsForObserver(events, 'alice').some((e) => e.visibility === 'secret')).toBe(true);
  });

  it('marks significant+ events for retention', () => {
    expect(mustRetainEvent(events[0]!)).toBe(false);
    expect(mustRetainEvent(events[1]!)).toBe(true);
  });
});
