export interface SceneClockState {
  locationId: string;
  localMinutes: number;
  activeCalls: number;
  lagMinutes: number;
  lagStatus: 'ok' | 'soft_lag' | 'critical_lag';
}

export interface LocalClockOptions {
  softLagMinutes?: number;
  criticalLagMinutes?: number;
}

/**
 * Manages independent local clocks per location anchored to the player's frontier clock.
 * - 1 active call in a scene halves that scene's speed.
 * - >1 active calls pause that scene only.
 * - Distant calls NEVER slow the player's scene.
 * - Exceeding critical lag stalls the frontier clock until caught up.
 */
export class LocalClockManager {
  private readonly clocks = new Map<string, number>();
  private readonly activeCalls = new Map<string, number>();
  private readonly softLagMinutes: number;
  private readonly criticalLagMinutes: number;

  constructor(locationIds: string[], initialMinutes: number, options?: LocalClockOptions) {
    this.softLagMinutes = options?.softLagMinutes ?? 5;
    this.criticalLagMinutes = options?.criticalLagMinutes ?? 15;
    for (const id of locationIds) {
      this.clocks.set(id, initialMinutes);
      this.activeCalls.set(id, 0);
    }
  }

  setActiveCalls(locationId: string, count: number): void {
    this.activeCalls.set(locationId, Math.max(0, count));
  }

  getLocalMinutes(locationId: string): number {
    return this.clocks.get(locationId) ?? 0;
  }

  /**
   * Advances all location clocks by `baseDeltaMinutes`.
   * Returns whether the player's frontier clock is stalled due to critical lag elsewhere.
   */
  tick(baseDeltaMinutes: number, playerLocationId: string): {
    frontierStalled: boolean;
    frontierAdvancedMinutes: number;
    softLaggingScenes: string[];
    criticalLaggingScenes: string[];
  } {
    const playerClock = this.clocks.get(playerLocationId) ?? 0;
    const softLaggingScenes: string[] = [];
    const criticalLaggingScenes: string[] = [];

    for (const [locId, current] of this.clocks.entries()) {
      if (locId === playerLocationId) continue;
      const lag = playerClock - current;
      if (lag >= this.criticalLagMinutes) {
        criticalLaggingScenes.push(locId);
      } else if (lag >= this.softLagMinutes) {
        softLaggingScenes.push(locId);
      }
    }

    const frontierStalled = criticalLaggingScenes.length > 0;
    const catchingUpScenes = new Set(criticalLaggingScenes);

    for (const [locId, current] of this.clocks.entries()) {
      if (locId === playerLocationId && frontierStalled) {
        continue; // Stall player clock until lagging scene catches up
      }
      const calls = this.activeCalls.get(locId) ?? 0;
      let multiplier = calls === 0 ? 1 : calls === 1 ? 0.5 : 0;
      // A critically lagging scene must always make progress, otherwise a
      // permanently paused scene would wedge the player's frontier forever.
      if (catchingUpScenes.has(locId) && multiplier === 0) multiplier = 0.5;
      this.clocks.set(locId, current + baseDeltaMinutes * multiplier);
    }

    const updatedFrontier = this.clocks.get(playerLocationId) ?? 0;
    const outSoft: string[] = [];
    for (const [locId, current] of this.clocks.entries()) {
      if (locId === playerLocationId) continue;
      const lag = updatedFrontier - current;
      if (lag >= this.softLagMinutes && lag < this.criticalLagMinutes) outSoft.push(locId);
    }

    return { frontierStalled, frontierAdvancedMinutes: (this.clocks.get(playerLocationId) ?? playerClock) - playerClock, softLaggingScenes: outSoft, criticalLaggingScenes };
  }

  /** Advances a single lagging scene clock to drain accumulated lag. */
  catchUp(locationId: string, minutes: number): number {
    const delta = Math.max(0, minutes);
    this.clocks.set(locationId, (this.clocks.get(locationId) ?? 0) + delta);
    return delta;
  }

  getState(locationId: string, playerLocationId: string): SceneClockState {
    const localMinutes = this.clocks.get(locationId) ?? 0;
    const frontier = this.clocks.get(playerLocationId) ?? localMinutes;
    const lagMinutes = Math.max(0, frontier - localMinutes);
    const lagStatus =
      lagMinutes >= this.criticalLagMinutes
        ? 'critical_lag'
        : lagMinutes >= this.softLagMinutes
          ? 'soft_lag'
          : 'ok';
    return {
      locationId,
      localMinutes,
      activeCalls: this.activeCalls.get(locationId) ?? 0,
      lagMinutes,
      lagStatus
    };
  }
}
