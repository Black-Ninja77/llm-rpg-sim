import type { ConnectionDef, LocationDef } from '@rpg-sim/content-schemas';

export interface ArrivalEntry {
  characterId: string;
  fromLocationId: string;
  toLocationId: string;
  departureSimMinutes: number;
  arrivalSimMinutes: number;
}

export interface EntryCheckResult {
  allowed: boolean;
  reason?: string;
  alternatives?: string[];
}

export interface WorldGraphSnapshot {
  locations: LocationDef[];
  connections: ConnectionDef[];
  arrivals: ArrivalEntry[];
}

function timeToMinutes(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export class WorldGraph {
  private readonly locations = new Map<string, LocationDef>();
  private readonly connections: ConnectionDef[] = [];
  private arrivals: ArrivalEntry[] = [];

  constructor(locations: LocationDef[], connections: ConnectionDef[]) {
    for (const loc of locations) {
      this.locations.set(loc.id, structuredClone(loc));
    }
    for (const conn of connections) {
      this.connections.push(structuredClone(conn));
    }
  }

  getLocation(locationId: string): LocationDef | undefined {
    return this.locations.get(locationId);
  }

  getAllLocations(): LocationDef[] {
    return [...this.locations.values()];
  }

  /** Finds a direct edge from -> to (respecting bidirectional flag). */
  findConnection(fromLocationId: string, toLocationId: string): ConnectionDef | undefined {
    return this.connections.find(
      (c) =>
        (c.fromLocationId === fromLocationId && c.toLocationId === toLocationId) ||
        (c.bidirectional && c.fromLocationId === toLocationId && c.toLocationId === fromLocationId)
    );
  }

  /** Returns all outbound edges from a location. */
  getOutboundConnections(fromLocationId: string): Array<{ toLocationId: string; connection: ConnectionDef }> {
    const out: Array<{ toLocationId: string; connection: ConnectionDef }> = [];
    for (const c of this.connections) {
      if (c.fromLocationId === fromLocationId) {
        out.push({ toLocationId: c.toLocationId, connection: c });
      } else if (c.bidirectional && c.toLocationId === fromLocationId) {
        out.push({ toLocationId: c.fromLocationId, connection: c });
      }
    }
    return out;
  }

  /**
   * Finds a multi-hop path through the graph (respecting one-way edges).
   * Used by zero-LLM schedules that name a destination rather than a single door.
   */
  findPath(
    fromLocationId: string,
    toLocationId: string
  ): { locationIds: string[]; totalMinutes: number } | undefined {
    if (fromLocationId === toLocationId) return { locationIds: [fromLocationId], totalMinutes: 0 };
    const visited = new Set<string>([fromLocationId]);
    const previous = new Map<string, { id: string; minutes: number }>();
    const queue = [fromLocationId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of this.getOutboundConnections(current)) {
        if (visited.has(edge.toLocationId)) continue;
        visited.add(edge.toLocationId);
        previous.set(edge.toLocationId, { id: current, minutes: edge.connection.travelMinutes });
        if (edge.toLocationId === toLocationId) {
          const locationIds = [toLocationId];
          let totalMinutes = 0;
          let cursor = toLocationId;
          while (cursor !== fromLocationId) {
            const step = previous.get(cursor)!;
            totalMinutes += step.minutes;
            cursor = step.id;
            locationIds.unshift(cursor);
          }
          return { locationIds, totalMinutes };
        }
        queue.push(edge.toLocationId);
      }
    }
    return undefined;
  }

  /** Returns hourly population level (0-10; 0 = fully private). */
  getPopulationAtHour(locationId: string, hour: number): number {
    const loc = this.locations.get(locationId);
    if (!loc) return 0;
    const h = ((Math.floor(hour) % 24) + 24) % 24;
    return loc.populationSchedule[h] ?? 0;
  }

  /** Evaluates lock state including optional time schedule. */
  isLocationLocked(locationId: string, minuteOfDay?: number): boolean {
    const loc = this.locations.get(locationId);
    if (!loc) return false;
    if (loc.lock.schedule && loc.lock.schedule.length > 0 && minuteOfDay !== undefined) {
      const m = ((Math.floor(minuteOfDay) % 1440) + 1440) % 1440;
      for (const entry of loc.lock.schedule) {
        const start = timeToMinutes(entry.startTime);
        const end = timeToMinutes(entry.endTime);
        const inWindow = start <= end ? m >= start && m < end : m >= start || m < end;
        if (inWindow) return entry.isLocked;
      }
    }
    return loc.lock.isLocked;
  }

  setLocationLocked(locationId: string, isLocked: boolean): void {
    const loc = this.locations.get(locationId);
    if (!loc) throw new Error(`Unknown location: ${locationId}`);
    loc.lock.isLocked = isLocked;
  }

  /** Checks whether a character can enter a destination location. */
  canEnter(
    fromLocationId: string,
    toLocationId: string,
    ownedKeys: string[],
    options?: { isPlayer?: boolean; minuteOfDay?: number; allowMultiHop?: boolean }
  ): EntryCheckResult {
    const dest = this.locations.get(toLocationId);
    if (!dest) {
      return { allowed: false, reason: `Destination "${toLocationId}" does not exist.` };
    }
    if (fromLocationId !== toLocationId && !this.findConnection(fromLocationId, toLocationId)) {
      if (!(options?.allowMultiHop && this.findPath(fromLocationId, toLocationId))) {
        return {
          allowed: false,
          reason: `No direct path from "${fromLocationId}" to "${toLocationId}".`
        };
      }
    }

    const locked = this.isLocationLocked(toLocationId, options?.minuteOfDay);
    if (locked) {
      const hasKey = dest.lock.allowedKeyIds.some((keyId) => ownedKeys.includes(keyId));
      if (!hasKey) {
        if (options?.isPlayer) {
          return {
            allowed: false,
            reason: `The door to ${dest.name} is locked. You don't have the key.`
          };
        }
        return {
          allowed: false,
          reason: `The door to ${dest.name} is locked and no matching key is held.`,
          alternatives: ['knock', 'wait', 'choose_other_route']
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Queues travel into the arrival queue.
   * Arrival time is max(departure + travelMinutes, destClockMinutes) so clocks never rewind.
   */
  scheduleArrival(
    characterId: string,
    fromLocationId: string,
    toLocationId: string,
    departureSimMinutes: number,
    destClockMinutes: number,
    travelMinutesOverride?: number
  ): ArrivalEntry {
    const conn = this.findConnection(fromLocationId, toLocationId);
    const travelMinutes = travelMinutesOverride ?? conn?.travelMinutes;
    if (travelMinutes === undefined) {
      throw new Error(`No connection from "${fromLocationId}" to "${toLocationId}"`);
    }
    const arrivalSimMinutes = Math.max(departureSimMinutes + travelMinutes, destClockMinutes);
    const entry: ArrivalEntry = {
      characterId,
      fromLocationId,
      toLocationId,
      departureSimMinutes,
      arrivalSimMinutes
    };
    this.arrivals = this.arrivals.filter((a) => a.characterId !== characterId);
    this.arrivals.push(entry);
    return entry;
  }

  /** Pops and returns all arrivals ready at or before `currentSimMinutes`. */
  flushArrivals(currentSimMinutes: number): ArrivalEntry[] {
    const ready: ArrivalEntry[] = [];
    const pending: ArrivalEntry[] = [];
    for (const a of this.arrivals) {
      if (a.arrivalSimMinutes <= currentSimMinutes) {
        ready.push(a);
      } else {
        pending.push(a);
      }
    }
    this.arrivals = pending;
    return ready;
  }

  getPendingArrivals(): ArrivalEntry[] {
    return this.arrivals.map((a) => ({ ...a }));
  }

  snapshot(): WorldGraphSnapshot {
    return {
      locations: structuredClone([...this.locations.values()]),
      connections: structuredClone(this.connections),
      arrivals: structuredClone(this.arrivals)
    };
  }
}
