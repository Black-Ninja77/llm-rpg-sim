import type { CharacterTracker } from '@rpg-sim/content-schemas';

export interface LocationTracker {
  locationId: string;
  occupants: string[];
  objectStates: Record<string, string>;
  population: number;
  isLocked: boolean;
}

export interface ItemTransferRequest {
  fromCharacterId: string;
  toCharacterId: string;
  itemId: string;
  quantity: number;
  expectedFromVersion?: number;
  expectedToVersion?: number;
}

export interface ItemTransferResult {
  ok: boolean;
  reason?: string;
}

export class TrackerStore {
  private readonly characters = new Map<string, CharacterTracker>();
  private readonly locations = new Map<string, LocationTracker>();

  setCharacter(tracker: CharacterTracker): void {
    this.characters.set(tracker.characterId, structuredClone(tracker));
  }

  getCharacter(characterId: string): CharacterTracker | undefined {
    const t = this.characters.get(characterId);
    return t ? structuredClone(t) : undefined;
  }

  getAllCharacters(): CharacterTracker[] {
    return [...this.characters.values()].map((t) => structuredClone(t));
  }

  setLocation(tracker: LocationTracker): void {
    this.locations.set(tracker.locationId, structuredClone(tracker));
  }

  getLocation(locationId: string): LocationTracker | undefined {
    const l = this.locations.get(locationId);
    return l ? structuredClone(l) : undefined;
  }

  getAllLocations(): LocationTracker[] {
    return [...this.locations.values()].map((l) => structuredClone(l));
  }

  /**
   * Atomic same-location, non-in-transit item transfer checking tracker versions.
   */
  transferItem(req: ItemTransferRequest): ItemTransferResult {
    if (req.quantity <= 0 || !Number.isInteger(req.quantity)) {
      return { ok: false, reason: 'Quantity must be a positive integer.' };
    }
    if (req.fromCharacterId === req.toCharacterId) {
      return { ok: false, reason: 'Cannot transfer an item to the same character.' };
    }

    const from = this.characters.get(req.fromCharacterId);
    const to = this.characters.get(req.toCharacterId);
    if (!from) return { ok: false, reason: `Source character "${req.fromCharacterId}" not found.` };
    if (!to) return { ok: false, reason: `Target character "${req.toCharacterId}" not found.` };

    if (from.status === 'in_transit' || from.inTransit) {
      return { ok: false, reason: `${from.characterId} is currently in transit.` };
    }
    if (to.status === 'in_transit' || to.inTransit) {
      return { ok: false, reason: `${to.characterId} is currently in transit.` };
    }
    if (from.locationId !== to.locationId) {
      return {
        ok: false,
        reason: `Characters must be in the same location (${from.locationId} != ${to.locationId}).`
      };
    }

    if (req.expectedFromVersion !== undefined && from.version !== req.expectedFromVersion) {
      return { ok: false, reason: 'Source tracker version mismatch (stale state).' };
    }
    if (req.expectedToVersion !== undefined && to.version !== req.expectedToVersion) {
      return { ok: false, reason: 'Target tracker version mismatch (stale state).' };
    }

    const sourceItem = from.inventory.find((i) => i.itemId === req.itemId);
    if (!sourceItem || sourceItem.quantity < req.quantity) {
      return { ok: false, reason: `${from.characterId} does not have ${req.quantity}x "${req.itemId}".` };
    }

    // Atomic commit
    sourceItem.quantity -= req.quantity;
    if (sourceItem.quantity === 0) {
      from.inventory = from.inventory.filter((i) => i.itemId !== req.itemId);
    }

    const targetItem = to.inventory.find((i) => i.itemId === req.itemId);
    if (targetItem) {
      targetItem.quantity += req.quantity;
    } else {
      to.inventory.push({ itemId: req.itemId, quantity: req.quantity });
    }

    from.version += 1;
    to.version += 1;
    return { ok: true };
  }

  /** Updates a character's location and bumps version. */
  moveCharacter(characterId: string, toLocationId: string): void {
    const c = this.characters.get(characterId);
    if (!c) throw new Error(`Unknown character: ${characterId}`);
    const prevLoc = this.locations.get(c.locationId);
    if (prevLoc) {
      prevLoc.occupants = prevLoc.occupants.filter((id) => id !== characterId);
    }
    c.locationId = toLocationId;
    c.inTransit = null;
    if (c.status === 'in_transit') c.status = 'awake';
    c.version += 1;
    const nextLoc = this.locations.get(toLocationId);
    if (nextLoc && !nextLoc.occupants.includes(characterId)) {
      nextLoc.occupants.push(characterId);
    }
  }
}
