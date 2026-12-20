export type ClockSpeed = 1 | 2 | 3 | 4;

export interface ClockState {
  /** Total simulated minutes elapsed since epoch startDate 00:00. */
  simMinutes: number;
  /** ISO date string YYYY-MM-DD representing day 0. */
  startDate: string;
  /** Whether the clock is paused. */
  paused: boolean;
  /** Speed multiplier (1x = 1 real second = 1 sim minute). */
  speed: ClockSpeed;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export interface FormattedSimTime {
  date: string;
  time: string;
  weekday: string;
  hour: number;
  minute: number;
  dayIndex: number;
}

/**
 * Deterministic global frontier clock.
 * Base rate: 1 real second = 1 simulated minute at 1x speed.
 */
export class SimClock {
  private simMinutes: number;
  private readonly startDate: string;
  private paused: boolean;
  private speed: ClockSpeed;

  constructor(options?: Partial<ClockState>) {
    this.startDate = options?.startDate ?? '2026-12-20';
    this.simMinutes = options?.simMinutes ?? 0;
    this.paused = options?.paused ?? false;
    this.speed = options?.speed ?? 1;
  }

  getSimMinutes(): number {
    return this.simMinutes;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getSpeed(): ClockSpeed {
    return this.speed;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  setSpeed(speed: ClockSpeed): void {
    this.speed = speed;
  }

  /**
   * Advances the clock by realSeconds (at 1x, 1 real second = 1 sim minute).
   * Returns the simulated minutes actually advanced (0 if paused).
   */
  tickRealSeconds(realSeconds: number): number {
    if (this.paused || realSeconds <= 0) {
      return 0;
    }
    const delta = realSeconds * this.speed;
    this.simMinutes += delta;
    return delta;
  }

  /**
   * Directly advances the clock by simMinutes (e.g., sleep skip or deterministic test step).
   * Never rewinds.
   */
  advanceSimMinutes(minutes: number): number {
    if (minutes <= 0) {
      return 0;
    }
    this.simMinutes += minutes;
    return minutes;
  }

  format(): FormattedSimTime {
    return formatSimTime(this.startDate, this.simMinutes);
  }

  getState(): ClockState {
    return {
      simMinutes: this.simMinutes,
      startDate: this.startDate,
      paused: this.paused,
      speed: this.speed
    };
  }

  static fromState(state: ClockState): SimClock {
    return new SimClock(state);
  }
}

export function formatSimTime(startDate: string, simMinutes: number): FormattedSimTime {
  const wholeMinutes = Math.floor(simMinutes);
  const dayIndex = Math.floor(wholeMinutes / 1440);
  const minuteOfDay = ((wholeMinutes % 1440) + 1440) % 1440;
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;

  const [y = 2026, m = 1, d = 1] = startDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + dayIndex));
  const date = utc.toISOString().slice(0, 10);
  const weekday = WEEKDAYS[utc.getUTCDay()] ?? 'Sunday';
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return { date, time, weekday, hour, minute, dayIndex };
}
