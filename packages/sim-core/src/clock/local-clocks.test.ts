import { describe, it, expect } from 'vitest';
import { LocalClockManager } from './local-clocks.js';

describe('T3-01 LocalClockManager', () => {
  it('slows only the calling scene and stalls player clock at critical lag', () => {
    const mgr = new LocalClockManager(['roomA', 'roomB'], 0, { softLagMinutes: 5, criticalLagMinutes: 15 });

    // Distant call in roomB does NOT slow roomA
    mgr.setActiveCalls('roomB', 2);
    const r1 = mgr.tick(6, 'roomA');
    expect(r1.frontierStalled).toBe(false);
    expect(mgr.getLocalMinutes('roomA')).toBe(6);
    expect(mgr.getLocalMinutes('roomB')).toBe(0);
    expect(r1.softLaggingScenes).toEqual(['roomB']);

    // Advance until critical lag reached
    mgr.tick(10, 'roomA'); // roomA = 16, roomB = 0 (lag = 16 >= 15)
    const r3 = mgr.tick(4, 'roomA');
    expect(r3.frontierStalled).toBe(true);
    expect(r3.criticalLaggingScenes).toEqual(['roomB']);
    expect(mgr.getLocalMinutes('roomA')).toBe(16); // stalled
  });
});
