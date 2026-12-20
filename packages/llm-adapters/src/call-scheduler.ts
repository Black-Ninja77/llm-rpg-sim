export type CallPriority = 'user' | 'user_scene' | 'catch_up' | 'background';

const PRIORITY_RANK: Record<CallPriority, number> = {
  user: 0,
  user_scene: 1,
  catch_up: 2,
  background: 3
};

export interface ScheduledCall {
  id: string;
  generationId: string;
  endpointId: string;
  priority: CallPriority;
  enqueuedAtMs: number;
  cancelled?: boolean;
}

/**
 * Priority call scheduler with per-endpoint concurrency limits and cancellation support.
 * Order: user -> user_scene -> catch_up -> background.
 */
export class PriorityCallScheduler {
  private readonly queue: ScheduledCall[] = [];
  private readonly activeByEndpoint = new Map<string, number>();
  private readonly limits = new Map<string, number>();
  private readonly cancelledGenIds = new Set<string>();

  setEndpointLimit(endpointId: string, maxConcurrent: number): void {
    this.limits.set(endpointId, Math.max(1, maxConcurrent));
  }

  enqueue(call: ScheduledCall): void {
    this.queue.push(call);
    this.queue.sort((a, b) => {
      const rankDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      return rankDiff !== 0 ? rankDiff : a.enqueuedAtMs - b.enqueuedAtMs;
    });
  }

  cancelGeneration(generationId: string): void {
    this.cancelledGenIds.add(generationId);
    for (const c of this.queue) {
      if (c.generationId === generationId) c.cancelled = true;
    }
  }

  isCancelled(generationId: string): boolean {
    return this.cancelledGenIds.has(generationId);
  }

  /** Pops the highest-priority runnable call honoring per-endpoint concurrency limits. */
  dequeueNext(): ScheduledCall | undefined {
    for (let i = 0; i < this.queue.length; i++) {
      const call = this.queue[i]!;
      if (call.cancelled || this.cancelledGenIds.has(call.generationId)) {
        this.queue.splice(i, 1);
        i--;
        continue;
      }
      const limit = this.limits.get(call.endpointId) ?? 2;
      const active = this.activeByEndpoint.get(call.endpointId) ?? 0;
      if (active < limit) {
        this.queue.splice(i, 1);
        this.activeByEndpoint.set(call.endpointId, active + 1);
        return call;
      }
    }
    return undefined;
  }

  complete(endpointId: string): void {
    const active = this.activeByEndpoint.get(endpointId) ?? 0;
    this.activeByEndpoint.set(endpointId, Math.max(0, active - 1));
  }

  getQueueLength(): number {
    return this.queue.filter((c) => !c.cancelled).length;
  }

  getQueuedCalls(): ScheduledCall[] {
    return this.queue.filter((call) => !call.cancelled).map((call) => ({ ...call }));
  }

  getActiveCount(): number {
    return [...this.activeByEndpoint.values()].reduce((sum, count) => sum + count, 0);
  }
}
