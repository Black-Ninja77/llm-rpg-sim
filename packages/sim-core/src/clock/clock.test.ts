import { describe, it, expect } from 'vitest';
import { SeededRng } from './prng.js';
import { SimClock } from './clock.js';

describe('T1-01 SeededRng & SimClock', () => {
  it('produces identical sequences for identical seeds and serializes cleanly', () => {
    const a = new SeededRng(42);
    const b = new SeededRng(42);
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).toEqual(seqB);

    const saved = a.getState();
    const restored = SeededRng.fromState(saved);
    expect(restored.next()).toBe(a.next());
    expect(restored.nextInt(1, 6)).toBe(a.nextInt(1, 6));
  });

  it('handles speed multipliers, pause, and formatting accurately', () => {
    const clock = new SimClock({ startDate: '2026-12-20', simMinutes: 0, speed: 1 });
    expect(clock.tickRealSeconds(10)).toBe(10);
    expect(clock.getSimMinutes()).toBe(10);

    clock.setSpeed(3);
    expect(clock.tickRealSeconds(10)).toBe(30);
    expect(clock.getSimMinutes()).toBe(40);

    clock.pause();
    expect(clock.tickRealSeconds(100)).toBe(0);
    expect(clock.getSimMinutes()).toBe(40);

    clock.resume();
    clock.advanceSimMinutes(1400); // total = 1440 (next day 00:00)
    const fmt = clock.format();
    expect(fmt.date).toBe('2026-12-21');
    expect(fmt.time).toBe('00:00');
    expect(fmt.dayIndex).toBe(1);
    expect(fmt.weekday).toBe('Monday');
  });
});
