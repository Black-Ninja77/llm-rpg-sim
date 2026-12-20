import type { DailySchedule, ScheduleItem } from '@rpg-sim/content-schemas';
import type { ToolRegistry } from '../tools/registry.js';
import type { WorldGraph } from '../world/world-graph.js';

export interface ScheduleValidationError {
  itemIndex: number;
  time: string;
  code: 'unknown_location' | 'unknown_tool' | 'time_order' | 'locked_no_key' | 'unreachable' | 'travel_time' | 'key_lost';
  message: string;
}

export interface ScheduleValidationResult {
  valid: boolean;
  errors: ScheduleValidationError[];
  warnings: string[];
}

export function timeToMinutes(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function validateDailySchedule(
  schedule: DailySchedule,
  options: {
    world: WorldGraph;
    tools: ToolRegistry;
    ownedKeys: string[];
    startLocationId?: string;
  }
): ScheduleValidationResult {
  const errors: ScheduleValidationError[] = [];
  const warnings: string[] = [];
  let prevMinutes = -1;
  let prevLocation = options.startLocationId;

  for (let i = 0; i < schedule.items.length; i++) {
    const item: ScheduleItem = schedule.items[i]!;
    const mins = timeToMinutes(item.time);

    if (mins < prevMinutes) {
      errors.push({
        itemIndex: i,
        time: item.time,
        code: 'time_order',
        message: `Schedule item at ${item.time} is earlier than previous item.`
      });
    }

    const loc = options.world.getLocation(item.location);
    if (!loc) {
      errors.push({
        itemIndex: i,
        time: item.time,
        code: 'unknown_location',
        message: `Unknown location "${item.location}".`
      });
    } else {
      if (options.world.isLocationLocked(item.location, mins)) {
        const hasKey = loc.lock.allowedKeyIds.some((k) => options.ownedKeys.includes(k));
        if (!hasKey) {
          errors.push({
            itemIndex: i,
            time: item.time,
            code: 'locked_no_key',
            message: `Location "${item.location}" is locked at ${item.time} and no key is held.`
          });
        }
      }
      if (prevLocation && prevLocation !== item.location) {
        const connection = options.world.findConnection(prevLocation, item.location);
        if (connection) {
          if (prevMinutes >= 0 && mins - prevMinutes < connection.travelMinutes) {
            errors.push({
              itemIndex: i,
              time: item.time,
              code: 'travel_time',
              message: `Only ${mins - prevMinutes} min between "${prevLocation}" and "${item.location}", but travel takes ${connection.travelMinutes} min.`
            });
          }
        } else if (!options.world.findPath(prevLocation, item.location)) {
          errors.push({
            itemIndex: i,
            time: item.time,
            code: 'unreachable',
            message: `No path from "${prevLocation}" to "${item.location}" at ${item.time}.`
          });
        }
      }
      prevLocation = item.location;
    }

    if (!options.tools.get(item.activity.tool)) {
      errors.push({
        itemIndex: i,
        time: item.time,
        code: 'unknown_tool',
        message: `Unknown tool "${item.activity.tool}".`
      });
    }

    prevMinutes = mins;
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function createGenericFallbackSchedule(day: string, characterId: string, homeLocationId: string): DailySchedule {
  return {
    day,
    characterId,
    items: [
      { time: '08:00', location: homeLocationId, activity: { tool: 'wake', args: {} } },
      { time: '09:00', location: homeLocationId, activity: { tool: 'wait', args: { reason: 'routine' } } },
      { time: '12:00', location: homeLocationId, activity: { tool: 'eat', args: {} } },
      { time: '22:00', location: homeLocationId, activity: { tool: 'sleep', args: {} } }
    ]
  };
}

/**
 * Fallback chain: primary (if valid) -> previous day schedule (if valid) -> generic template.
 */
export function resolveScheduleWithFallback(
  day: string,
  characterId: string,
  homeLocationId: string,
  candidates: Array<DailySchedule | undefined>,
  validateOpts: { world: WorldGraph; tools: ToolRegistry; ownedKeys: string[]; startLocationId?: string }
): { schedule: DailySchedule; source: 'primary' | 'previous_day' | 'generic_template'; validation: ScheduleValidationResult } {
  const sources = ['primary', 'previous_day'] as const;
  for (let i = 0; i < Math.min(candidates.length, 2); i++) {
    const candidate = candidates[i];
    if (!candidate) continue;
    const validation = validateDailySchedule(candidate, validateOpts);
    if (validation.valid) {
      return { schedule: candidate, source: sources[i]!, validation };
    }
  }
  const generic = createGenericFallbackSchedule(day, characterId, homeLocationId);
  return {
    schedule: generic,
    source: 'generic_template',
    validation: validateDailySchedule(generic, validateOpts)
  };
}

/**
 * Revalidation hook for key/world changes mid-day: flags later items whose
 * location became unreachable because a held key was transferred away.
 */
export function revalidateScheduleAfterKeyChange(
  schedule: DailySchedule,
  options: {
    world: WorldGraph;
    tools: ToolRegistry;
    ownedKeys: string[];
    previousOwnedKeys: string[];
    startLocationId?: string;
  }
): ScheduleValidationResult {
  const result = validateDailySchedule(schedule, options);
  for (let i = 0; i < schedule.items.length; i++) {
    const item = schedule.items[i]!;
    const minuteOfDay = timeToMinutes(item.time);
    if (!options.world.isLocationLocked(item.location, minuteOfDay)) continue;
    const location = options.world.getLocation(item.location);
    if (!location) continue;
    const hadKey = location.lock.allowedKeyIds.some((key) => options.previousOwnedKeys.includes(key));
    const hasKey = location.lock.allowedKeyIds.some((key) => options.ownedKeys.includes(key));
    if (hadKey && !hasKey) {
      result.errors.push({
        itemIndex: i,
        time: item.time,
        code: 'key_lost',
        message: `Key for "${item.location}" was transferred away; item at ${item.time} is now unreachable.`
      });
    }
  }
  result.valid = result.errors.length === 0;
  return result;
}
