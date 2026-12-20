import type { DailySchedule } from '@rpg-sim/content-schemas';
import type { TurnTransactionPipeline, TransactionResult } from '../transactions/pipeline.js';
import type { TrackerStore } from '../state/tracker-store.js';
import { timeToMinutes } from './schedule-validator.js';

export type NamelessCategory = 'world_npc' | 'promoted' | 'ambient';

export interface NamelessCharacter {
  id: string;
  name: string;
  role: string;
  locationId: string;
  category: NamelessCategory;
}

/**
 * Manages nameless characters per location.
 * Population 0 hides promoted & ambient NPCs, but World NPCs always persist.
 */
export class NamelessRoster {
  private readonly npcs = new Map<string, NamelessCharacter>();

  register(npc: NamelessCharacter): void {
    this.npcs.set(npc.id, { ...npc });
  }

  getVisibleAtLocation(locationId: string, population: number): NamelessCharacter[] {
    const out: NamelessCharacter[] = [];
    for (const npc of this.npcs.values()) {
      if (npc.locationId !== locationId) continue;
      if (npc.category === 'world_npc' || population > 0) {
        out.push({ ...npc });
      }
    }
    return out;
  }
}

/**
 * Executes due daily schedule items with ZERO LLM calls.
 */
export class ZeroLlmScheduleRunner {
  private readonly schedules = new Map<string, DailySchedule>();
  private readonly executedKeys = new Set<string>();
  private readonly frozenCharacters = new Set<string>();

  setSchedule(characterId: string, schedule: DailySchedule): void {
    this.schedules.set(characterId, schedule);
  }

  setFrozen(characterId: string, frozen: boolean): void {
    if (frozen) this.frozenCharacters.add(characterId);
    else this.frozenCharacters.delete(characterId);
  }

  isFrozen(characterId: string): boolean {
    return this.frozenCharacters.has(characterId);
  }

/** Executes due items from the schedule matching the current calendar date. */
  tick(currentDate: string, currentSimMinutes: number, pipeline: TurnTransactionPipeline, trackers: TrackerStore): TransactionResult[] {
    const minuteOfDay = ((Math.floor(currentSimMinutes) % 1440) + 1440) % 1440;
    const results: TransactionResult[] = [];

    for (const [characterId, schedule] of this.schedules.entries()) {
      if (this.frozenCharacters.has(characterId) || schedule.day !== currentDate) continue;
      for (let i = 0; i < schedule.items.length; i++) {
        const item = schedule.items[i]!;
        const dueMin = timeToMinutes(item.time);
        const key = `${characterId}:${currentDate}:${i}`;
        if (dueMin > minuteOfDay || this.executedKeys.has(key)) continue;

        // Move first if needed. Do not execute the scheduled activity if entry fails.
        const actor = trackers.getCharacter(characterId);
        if (!actor) continue;
        this.executedKeys.add(key);
        if (actor.status === 'asleep' && item.activity.tool !== 'sleep') {
          results.push(pipeline.execute({
            txId: `sched-wake-${key}`,
            idempotencyKey: `sched-wake-${key}`,
            actorId: characterId,
            tool: 'wake',
            args: {},
            simMinutes: currentSimMinutes
          }));
        }
        if (actor.locationId !== item.location) {
          const movement = pipeline.execute({
            txId: `sched-move-${key}`,
            idempotencyKey: `sched-move-${key}`,
            actorId: characterId,
            tool: 'move',
            args: { toLocationId: item.location },
            simMinutes: currentSimMinutes
          });
          results.push(movement);
          if (movement.status !== 'committed') continue;
        }

        results.push(pipeline.execute({
            txId: `sched-act-${key}`,
            idempotencyKey: `sched-act-${key}`,
            actorId: characterId,
            tool: item.activity.tool,
            args: item.activity.args ?? {},
            simMinutes: currentSimMinutes
          }));
      }
    }
    return results;
  }
}
