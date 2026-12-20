import type { WorldPackage } from '@rpg-sim/content-schemas';

export interface WorldValidationIssue {
  code: 'unreachable_location' | 'broken_connection' | 'missing_key_definition' | 'population_gap';
  message: string;
}

/**
 * Validates a WorldPackage for World Builder checks:
 * unreachable locations, broken door connections, missing keys, and population schedule gaps.
 */
export function validateWorldPackage(world: WorldPackage): WorldValidationIssue[] {
  const issues: WorldValidationIssue[] = [];
  const locIds = new Set(world.locations.map((l) => l.id));
  const itemIds = new Set(world.items.map((i) => String(i['id'] ?? '')));

  // Broken connections
  const adj = new Map<string, Set<string>>();
  for (const id of locIds) adj.set(id, new Set());

  for (const conn of world.connections) {
    if (!locIds.has(conn.fromLocationId) || !locIds.has(conn.toLocationId)) {
      issues.push({
        code: 'broken_connection',
        message: `Connection "${conn.id}" references missing location (${conn.fromLocationId} -> ${conn.toLocationId}).`
      });
      continue;
    }
    adj.get(conn.fromLocationId)?.add(conn.toLocationId);
    if (conn.bidirectional) adj.get(conn.toLocationId)?.add(conn.fromLocationId);
  }

  // Reachability from first location
  const start = world.locations[0]?.id;
  if (start) {
    const visited = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const next of adj.get(cur) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    for (const loc of world.locations) {
      if (!visited.has(loc.id)) {
        issues.push({
          code: 'unreachable_location',
          message: `Location "${loc.id}" is unreachable from "${start}".`
        });
      }
    }
  }

  // Population schedule gaps & missing key references
  for (const loc of world.locations) {
    if (loc.populationSchedule.length !== 24) {
      issues.push({
        code: 'population_gap',
        message: `Location "${loc.id}" populationSchedule must have 24 hourly entries.`
      });
    }
    for (const keyId of loc.lock.allowedKeyIds) {
      if (itemIds.size > 0 && !itemIds.has(keyId)) {
        issues.push({
          code: 'missing_key_definition',
          message: `Location "${loc.id}" references key "${keyId}" not found in world.items.`
        });
      }
    }
  }

  return issues;
}
