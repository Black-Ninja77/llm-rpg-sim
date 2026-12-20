import { describe, it, expect } from 'vitest';
import { PriorityCallScheduler } from './call-scheduler.js';

describe('T3-02 PriorityCallScheduler', () => {
  it('preempts background calls with user calls and skips cancelled generations', () => {
    const sched = new PriorityCallScheduler();
    sched.setEndpointLimit('ep1', 1);

    sched.enqueue({ id: 'bg', generationId: 'g1', endpointId: 'ep1', priority: 'background', enqueuedAtMs: 1 });
    sched.enqueue({ id: 'usr', generationId: 'g2', endpointId: 'ep1', priority: 'user', enqueuedAtMs: 2 });
    sched.enqueue({ id: 'cu', generationId: 'g3', endpointId: 'ep1', priority: 'catch_up', enqueuedAtMs: 3 });

    sched.cancelGeneration('g3');
    expect(sched.getQueuedCalls().map((call) => call.priority)).toEqual(['user', 'background']);

    const first = sched.dequeueNext();
    expect(first?.id).toBe('usr');
    expect(sched.getActiveCount()).toBe(1);
    expect(sched.dequeueNext()).toBeUndefined(); // limit = 1

    sched.complete('ep1');
    const second = sched.dequeueNext();
    expect(second?.id).toBe('bg'); // g3 cancelled & skipped
  });
});
