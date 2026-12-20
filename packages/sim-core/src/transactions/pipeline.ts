import type { EventLog, SimEvent } from '../state/event-log.js';
import type { TrackerStore } from '../state/tracker-store.js';
import type { ToolRegistry } from '../tools/registry.js';
import type { WorldGraph } from '../world/world-graph.js';

export interface ToolProposal {
  txId: string;
  idempotencyKey: string;
  actorId: string;
  tool: string;
  args: Record<string, unknown>;
  simMinutes: number;
  isPlayer?: boolean;
  /** Optional currently active tools for this actor to check concurrency locks. */
  activeTools?: string[];
}

export interface TransactionResult {
  status: 'committed' | 'rejected' | 'duplicate';
  txId: string;
  reason?: string;
  event?: SimEvent;
}

export interface PipelineDeps {
  tools: ToolRegistry;
  world: WorldGraph;
  trackers: TrackerStore;
  events: EventLog;
}

/**
 * 3-phase turn transaction pipeline: proposal -> validation -> commit.
 * Guarantees idempotency and ensures failed validations leave trackers untouched.
 */
export class TurnTransactionPipeline {
  private readonly seenKeys = new Set<string>();
  private readonly rejections: Array<{ txId: string; actorId: string; tool: string; reason: string }> = [];

  constructor(private readonly deps: PipelineDeps) {}

  getRejections() {
    return [...this.rejections];
  }

  execute(proposal: ToolProposal): TransactionResult {
    // Idempotency check
    if (this.seenKeys.has(proposal.idempotencyKey)) {
      return { status: 'duplicate', txId: proposal.txId };
    }

    // Phase 1 & 2: Validation
    const toolDef = this.deps.tools.get(proposal.tool);
    if (!toolDef) {
      return this.reject(proposal, `Unknown tool "${proposal.tool}".`);
    }

    const actor = this.deps.trackers.getCharacter(proposal.actorId);
    if (!actor) {
      return this.reject(proposal, `Unknown actor "${proposal.actorId}".`);
    }

    // Check resource lock compatibility against any active tools
    if (proposal.activeTools && proposal.activeTools.length > 0) {
      for (const active of proposal.activeTools) {
        if (!this.deps.tools.canRunConcurrently(active, proposal.tool)) {
          return this.reject(
            proposal,
            `Tool "${proposal.tool}" conflicts with active tool "${active}".`
          );
        }
      }
    }

    // Tool-specific validation & atomic commit
    let summary = `${actor.characterId} performed ${proposal.tool}.`;
    let locationId = actor.locationId;
    let participants = [actor.characterId];

    if (proposal.tool === 'move') {
      const targetLocationId = String(proposal.args['toLocationId'] ?? proposal.args['locationId'] ?? '');
      const check = this.deps.world.canEnter(actor.locationId, targetLocationId, actor.keys, {
        isPlayer: proposal.isPlayer,
        minuteOfDay: proposal.simMinutes % 1440
      });
      if (!check.allowed) {
        return this.reject(proposal, check.reason ?? 'Movement denied.');
      }
      this.deps.trackers.moveCharacter(actor.characterId, targetLocationId);
      locationId = targetLocationId;
      summary = `${actor.characterId} moved from ${actor.locationId} to ${targetLocationId}.`;
    } else if (proposal.tool === 'give_item') {
      const toCharacterId = String(proposal.args['toCharacterId'] ?? '');
      const itemId = String(proposal.args['itemId'] ?? '');
      const quantity = Number(proposal.args['quantity'] ?? 1);
      const result = this.deps.trackers.transferItem({
        fromCharacterId: actor.characterId,
        toCharacterId,
        itemId,
        quantity
      });
      if (!result.ok) {
        return this.reject(proposal, result.reason ?? 'Item transfer failed.');
      }
      participants = [actor.characterId, toCharacterId];
      summary = `${actor.characterId} gave ${quantity}x ${itemId} to ${toCharacterId}.`;
    } else if (proposal.tool === 'take_item') {
      const fromCharacterId = String(proposal.args['fromCharacterId'] ?? '');
      const itemId = String(proposal.args['itemId'] ?? '');
      const quantity = Number(proposal.args['quantity'] ?? 1);
      const result = this.deps.trackers.transferItem({
        fromCharacterId,
        toCharacterId: actor.characterId,
        itemId,
        quantity
      });
      if (!result.ok) {
        return this.reject(proposal, result.reason ?? 'Item transfer failed.');
      }
      participants = [actor.characterId, fromCharacterId];
      summary = `${actor.characterId} took ${quantity}x ${itemId} from ${fromCharacterId}.`;
    } else if (proposal.tool === 'knock') {
      summary = `${actor.characterId} knocked on the door to ${String(proposal.args['destinationId'] ?? 'the next room')}.`;
    } else if (proposal.tool === 'move_within_room') {
      const x = Number(proposal.args['x']); const y = Number(proposal.args['y']);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return this.reject(proposal, 'Room position must be normalized between 0 and 1.');
      summary = `${actor.characterId} moved within ${locationId} to (${x.toFixed(2)}, ${y.toFixed(2)}).`;
    } else if (proposal.tool === 'do_here') {
      summary = `${actor.characterId} attempted an action here: ${String(proposal.args['description'] ?? 'look around')}.`;
    } else if (proposal.tool === 'change_outfit') {
      const outfit = String(proposal.args['outfit'] ?? '').trim();
      if (!outfit) return this.reject(proposal, 'An outfit description is required.');
      actor.outfit = outfit;
      actor.version += 1;
      this.deps.trackers.setCharacter(actor);
      summary = `${actor.characterId} changed into ${outfit}.`;
    } else if (proposal.tool === 'wake' || proposal.tool === 'wakeful' || proposal.tool === 'sleep') {
      actor.status = proposal.tool === 'sleep' ? 'asleep' : proposal.tool === 'wakeful' ? 'wakeful' : 'awake';
      actor.version += 1;
      this.deps.trackers.setCharacter(actor);
      summary = proposal.tool === 'sleep' ? `${actor.characterId} went to sleep.` : proposal.tool === 'wakeful' ? `${actor.characterId} became wakeful.` : `${actor.characterId} woke up.`;
    }

    // Phase 3: Commit event
    const loc = this.deps.trackers.getLocation(locationId);
    const witnesses = loc ? [...new Set([...loc.occupants, ...participants])] : [...participants];
    const event = this.deps.events.append({
      txId: proposal.txId,
      simMinutes: proposal.simMinutes,
      type: proposal.tool,
      locationId,
      participants,
      witnesses,
      visibility: 'public',
      importance: 'normal',
      summary,
      payload: proposal.args
    });

    this.seenKeys.add(proposal.idempotencyKey);
    return { status: 'committed', txId: proposal.txId, event };
  }

  private reject(proposal: ToolProposal, reason: string): TransactionResult {
    this.rejections.push({
      txId: proposal.txId,
      actorId: proposal.actorId,
      tool: proposal.tool,
      reason
    });
    return { status: 'rejected', txId: proposal.txId, reason };
  }
}
