import { SeededRng } from '@rpg-sim/sim-core';

export interface SceneTokenInput {
  id: string;
  label: string;
  role: 'player' | 'named_agent' | 'world_npc' | 'ambient' | 'object';
  locationId: string;
  inTransit?: boolean;
  hidden?: boolean;
  preferredPosition?: { x: number; y: number };
}

export interface PlacedToken {
  id: string;
  label: string;
  role: SceneTokenInput['role'];
  x: number;
  y: number;
  zone: 'center' | 'edge';
}

/**
 * Deterministic top-down room layout seeded by `(visitSeed, locationId)`.
 * - Reopening Observer Mode, regenerating, or loading a save reproduces exact coordinates.
 * - Hidden, distant, or in-transit entities NEVER render.
 * - Player & named agents get center priority; minor/ambient NPCs and objects are placed near edges.
 * - Candidates are collision checked so tokens and objects do not overlap.
 */
export function computeDeterministicSceneLayout(
  roomLocationId: string,
  width: number,
  height: number,
  visitSeed: number,
  entities: readonly SceneTokenInput[]
): PlacedToken[] {
  const hash = [...roomLocationId].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, visitSeed >>> 0);
  const rng = new SeededRng(hash);

  const visible = entities
    .filter((e) => e.locationId === roomLocationId && !e.inTransit && !e.hidden)
    .sort((a, b) => a.id.localeCompare(b.id)); // stable input order regardless of insertion order

  const placed: PlacedToken[] = [];
  const isCenter = (role: SceneTokenInput['role']) => role === 'player' || role === 'named_agent';
  const centerEntities = visible.filter((entity) => isCenter(entity.role));
  const edgeEntities = visible.filter((entity) => !isCenter(entity.role));
  const centerCandidates: Array<{ x: number; y: number }> = [];
  for (let y = Math.round(height * 0.28); y <= height * 0.72; y += 38) {
    for (let x = Math.round(width * 0.28); x <= width * 0.72; x += 38) centerCandidates.push({ x, y });
  }
  const edgeCandidates: Array<{ x: number; y: number }> = [];
  const horizontalCount = Math.max(2, Math.floor(width / 27));
  const verticalCount = Math.max(2, Math.floor(height / 27));
  for (let i = 0; i <= horizontalCount; i += 1) {
    const x = Math.round(width * (0.08 + (0.84 * i) / horizontalCount));
    edgeCandidates.push({ x, y: Math.round(height * 0.12) }, { x, y: Math.round(height * 0.88) });
  }
  for (let i = 1; i < verticalCount; i += 1) {
    const y = Math.round(height * (0.12 + (0.76 * i) / verticalCount));
    edgeCandidates.push({ x: Math.round(width * 0.08), y }, { x: Math.round(width * 0.92), y });
  }

  const placeGroup = (group: SceneTokenInput[], candidates: Array<{ x: number; y: number }>, zone: PlacedToken['zone']) => {
    for (const entity of group) {
      if (candidates.length === 0) break;
      const preferredStart = entity.preferredPosition
        ? candidates.reduce((bestIndex, candidate, index) => {
            const best = candidates[bestIndex]!;
            return Math.hypot(candidate.x - entity.preferredPosition!.x, candidate.y - entity.preferredPosition!.y) < Math.hypot(best.x - entity.preferredPosition!.x, best.y - entity.preferredPosition!.y) ? index : bestIndex;
          }, 0)
        : rng.nextInt(0, candidates.length - 1);
      const start = preferredStart;
      let chosen = candidates[start]!;
      let found = false;
      for (let offset = 0; offset < candidates.length; offset += 1) {
        const candidate = candidates[(start + offset) % candidates.length]!;
        const clear = placed.every((other) => {
          const bothCenter = zone === 'center' && other.zone === 'center';
          const minimum = bothCenter ? 34 : entity.role === 'ambient' && other.role === 'ambient' ? 22 : 28;
          return Math.hypot(candidate.x - other.x, candidate.y - other.y) >= minimum;
        });
        if (clear) { chosen = candidate; found = true; break; }
      }
      // In an unusually dense room, retain deterministic positions and use the least occupied candidate.
      if (!found) chosen = candidates.reduce((best, candidate) => {
        const score = placed.reduce((sum, other) => sum + 1 / Math.max(1, Math.hypot(candidate.x - other.x, candidate.y - other.y)), 0);
        const bestScore = placed.reduce((sum, other) => sum + 1 / Math.max(1, Math.hypot(best.x - other.x, best.y - other.y)), 0);
        return score < bestScore ? candidate : best;
      }, candidates[start]!);
      placed.push({ id: entity.id, label: entity.label, role: entity.role, x: chosen.x, y: chosen.y, zone });
    }
  };
  placeGroup(centerEntities, centerCandidates, 'center');
  placeGroup(edgeEntities, edgeCandidates, 'edge');

  return placed.sort((a, b) => a.id.localeCompare(b.id));
}
