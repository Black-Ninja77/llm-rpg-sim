import { parseAppointment, type Appointment, type DailySchedule, type WorldPackage } from '@rpg-sim/content-schemas';
import type { SaveSlotRecord } from '@rpg-sim/persistence';
import type { RelationshipHistoryRecord } from '@rpg-sim/sim-core';
import {
  EventLog,
  SeededRng,
  SimClock,
  ToolRegistry,
  TrackerStore,
  TurnTransactionPipeline,
  WorldGraph,
  LocalClockManager,
  ZeroLlmScheduleRunner,
  NamelessRoster,
  resolveNarration,
  InteractionCoordinator,
  WakefulManager,
  MemoryManager,
  validateExtractedFacts,
  type ClockState,
  type LocationTracker,
  type WorldGraphSnapshot,
  type MemoryBankEntry,
  type ClockSpeed,
  type SimEvent,
  type WakeCandidateEvent,
  type WakeFilter
} from '@rpg-sim/sim-core';
import { generateNoLlmReply } from '@rpg-sim/llm-adapters';
import type { ImportedCharacterCard, CardImportWarning } from '@rpg-sim/card-importer';
import { importSillyTavernCard } from '@rpg-sim/card-importer';
import { SqliteStoreAdapter } from './sqlite-store-adapter.js';
import { InMemoryBranchManager } from './in-memory-branch-manager.js';

export interface FeedItem {
  id: string;
  kind: 'narrator' | 'dialogue' | 'action' | 'system';
  speaker?: string;
  text: string;
  timeLabel: string;
}

export interface SerializedWorldState {
  clock: ClockState;
  prng: { seed: number };
  events: SimEvent[];
  archivedSeqs: number[];
  characterTrackers: ReturnType<TrackerStore['getAllCharacters']>;
  locationTrackers: LocationTracker[];
  world: WorldGraphSnapshot;
  schedules: Array<[string, DailySchedule]>;
  appointments: Appointment[];
  feed: FeedItem[];
  banks: Record<string, MemoryBankEntry[]>;
  relationshipHistory: RelationshipHistoryRecord[];
}

export interface PlayableAppSettings {
  endpointUrl: string;
  model: string;
  noLlmMode: boolean;
}

/**
 * First Playable Milestone controller for `packages/app`.
 * Drives the Top Bar (clock/speed/pause), Roster, typed Scene Feed (never think blocks),
 * Say/Do actions, door travel, item transfers, and Drawer state.
 */
export class PlayableAppController {
  clock: SimClock;
  world: WorldGraph;
  readonly trackers: TrackerStore;
  readonly events: EventLog;
  readonly tools: ToolRegistry;
  pipeline: TurnTransactionPipeline;
  readonly playerId = 'player';
  readonly feed: FeedItem[] = [];
  readonly appointments: Appointment[] = [];
  readonly localClocks: LocalClockManager;
  readonly scheduleRunner = new ZeroLlmScheduleRunner();
  readonly narratorRoster = new NamelessRoster();
  readonly wakeful: WakefulManager;
  readonly interaction = new InteractionCoordinator();
  readonly memory: MemoryManager;
  readonly persistence: {
    saveSlot(slot: SaveSlotRecord): void;
    loadSlot(id: string): SaveSlotRecord | undefined;
    appendEvent(event: SimEvent): void;
    saveTracker(tracker: import('@rpg-sim/content-schemas').CharacterTracker): void;
    saveAppointment(appointment: Appointment): void;
    saveRelationshipHistory(record: RelationshipHistoryRecord): void;
  };
  readonly branches: InMemoryBranchManager;
  rng = new SeededRng(2026);
  currentSaveId: string | null = null;
  readonly relationshipHistory: RelationshipHistoryRecord[] = [];
  private readonly lastForceWakeAt = new Map<string, number>();
  private readonly followDecisions = new Set<string>();
  settings: PlayableAppSettings;

  // Card Library state (T5-01)
  readonly cards: ImportedCharacterCard[] = [];
  selectedCardId: string | null = null;

  constructor(worldDef: WorldPackage, settings?: Partial<PlayableAppSettings>) {
    // Use SqliteStoreAdapter (wraps InMemoryPersistence) for browser builds.
    // Electron builds can override this.persistence with a real SqliteStore after construction.
    this.persistence = new SqliteStoreAdapter() as never;
    this.branches = new InMemoryBranchManager();
    this.clock = new SimClock({ startDate: '2026-12-20', simMinutes: 480, speed: 1 });
    this.wakeful = new WakefulManager(worldDef.settings?.maxWakefulPerLocation ?? 2);
    this.memory = new MemoryManager({ cooldownHours: worldDef.settings?.sleepSummarizationCooldownHours ?? 12 });
    this.world = new WorldGraph(worldDef.locations, worldDef.connections);
    this.localClocks = new LocalClockManager(worldDef.locations.map((location) => location.id), 480);
    this.trackers = new TrackerStore();
    this.events = new EventLog();
    this.tools = new ToolRegistry();
    this.pipeline = new TurnTransactionPipeline({
      tools: this.tools,
      world: this.world,
      trackers: this.trackers,
      events: this.events
    });
    this.settings = {
      endpointUrl: settings?.endpointUrl ?? 'http://localhost:1234/v1',
      model: settings?.model ?? 'local-model',
      noLlmMode: settings?.noLlmMode ?? true
    };

    const startLoc = worldDef.locations[0]!.id;
    for (const loc of worldDef.locations) {
      this.trackers.setLocation({
        locationId: loc.id,
        occupants: [],
        objectStates: {},
        population: loc.populationSchedule[8] ?? 0,
        isLocked: loc.lock.isLocked
      });
    }

    // Add player
    this.trackers.setCharacter({
      characterId: this.playerId,
      version: 0,
      locationId: startLoc,
      outfit: 'casual',
      inventory: [{ itemId: 'notebook', quantity: 1 }],
      keys: [],
      status: 'awake',
      relationships: {},
      dailyRewriteCount: 0,
      scheduleOverrides: []
    });
    const locState = this.trackers.getLocation(startLoc)!;
    locState.occupants.push(this.playerId);
    this.trackers.setLocation(locState);

    // Add named characters from world definition
    for (const rawChar of worldDef.characters) {
      const id = String(rawChar['id'] ?? '');
      if (!id) continue;
      const charLoc = String(rawChar['locationId'] ?? startLoc);
      this.trackers.setCharacter({
        characterId: id,
        version: 0,
        locationId: this.world.getLocation(charLoc) ? charLoc : startLoc,
        outfit: 'everyday',
        inventory: [],
        keys: [],
        status: 'awake',
        relationships: {},
        dailyRewriteCount: 0,
        scheduleOverrides: []
      });
      const targetLoc = this.trackers.getLocation(this.world.getLocation(charLoc) ? charLoc : startLoc);
      if (targetLoc && !targetLoc.occupants.includes(id)) {
        targetLoc.occupants.push(id);
        this.trackers.setLocation(targetLoc);
      }
    }

    for (const npc of worldDef.worldNpcs ?? []) {
      const locationId = String(npc['originLocationId'] ?? startLoc);
      const name = String(npc['name'] ?? npc['id'] ?? 'Unknown');
      this.narratorRoster.register({
        id: String(npc['id'] ?? name),
        name,
        role: String(npc['role'] ?? 'resident'),
        locationId: this.world.getLocation(locationId) ? locationId : startLoc,
        category: (npc['category'] as 'world_npc' | 'promoted' | 'ambient') ?? 'world_npc'
      });
    }

    this.pushFeed('system', `Loaded world "${worldDef.name}".`);
  }

  setPaused(paused: boolean): void {
    this.clock.setPaused(paused);
  }

  setSpeed(speed: ClockSpeed): void {
    this.clock.setSpeed(speed);
  }

  advanceSimulation(realSeconds: number): number {
    if (this.clock.isPaused() || realSeconds <= 0) return 0;
    const requested = realSeconds * this.clock.getSpeed();
    const playerLocationId = this.getPlayerLocationId();
    const tick = this.localClocks.tick(requested, playerLocationId);
    if (tick.frontierStalled) return 0;
    const advanced = this.clock.advanceSimMinutes(tick.frontierAdvancedMinutes);
    this.tickSchedules();
    return advanced;
  }

  advanceBySimulationMinutes(minutes: number): number {
    if (!Number.isFinite(minutes) || minutes <= 0 || this.clock.isPaused()) return 0;
    const playerLocationId = this.getPlayerLocationId();
    const tick = this.localClocks.tick(minutes, playerLocationId);
    if (tick.frontierStalled) return 0;
    const advanced = this.clock.advanceSimMinutes(tick.frontierAdvancedMinutes);
    this.tickSchedules();
    return advanced;
  }

  setActiveSceneCalls(locationId: string, count: number): void { this.localClocks.setActiveCalls(locationId, count); }

  setDailySchedule(schedule: DailySchedule): void {
    if (schedule.characterId && this.trackers.getCharacter(schedule.characterId)) this.scheduleRunner.setSchedule(schedule.characterId, schedule);
  }

  setScheduleFrozen(characterId: string, frozen: boolean): boolean {
    if (!this.trackers.getCharacter(characterId) || characterId === this.playerId) return false;
    this.scheduleRunner.setFrozen(characterId, frozen);
    return true;
  }

  isScheduleFrozen(characterId: string): boolean { return this.scheduleRunner.isFrozen(characterId); }

  /** Registers a wake filter; characters without one ignore background events by default. */
  setWakeFilter(characterId: string, filter: WakeFilter): void {
    if (this.trackers.getCharacter(characterId) && characterId !== this.playerId) {
      this.wakeful.setFilter(characterId, filter);
    }
  }

  /**
   * Dispatches a committed event to wakeful agents. Matching events are batched
   * into one reaction window per character; unmatched chatter triggers nothing.
   */
  private dispatchToWakeful(event: SimEvent): void {
    if (event.payload['isReaction'] === true) return;
    const candidate: WakeCandidateEvent = {
      id: `event-${event.seq}`,
      locationId: event.locationId,
      isPlayerArrival: event.type === 'move' && event.participants.includes(this.playerId),
      text: event.summary,
      actorTags: event.participants
    };
    const matched: string[] = [];
    for (const characterId of this.wakeful.getFilteredCharacterIds()) {
      if (this.wakeful.evaluateEvent(characterId, candidate)) {
        this.wakeful.enterWakeful(event.locationId, characterId);
        matched.push(characterId);
      }
    }
    for (const characterId of matched) {
      const batch = this.wakeful.flushBatch(characterId);
      if (batch.length === 0) continue;
      this.pushFeed('system', `${characterId} woke in reaction to ${batch.length} event(s).`);
      if (this.settings.noLlmMode) {
        const location = this.world.getLocation(event.locationId);
        const reply = generateNoLlmReply({
          characterName: characterId,
          locationName: location?.name ?? event.locationId,
          timeLabel: this.clock.format().time,
          userInput: batch.map((e) => e.text).join('; ')
        });
        this.speak(characterId, reply, this.playerId, { isReaction: true });
      }
    }
  }

  performSelfAction(action: 'eat' | 'sleep' | 'change_outfit' | 'use_item' | 'wait' | 'end_conversation'): boolean {
    if (action === 'sleep') return this.sleepPlayer();
    const duration = action === 'eat' ? 20 : action === 'wait' ? 10 : action === 'end_conversation' ? 0 : 5;
    const args: Record<string, unknown> = action === 'change_outfit'
      ? { outfit: 'casual' }
      : action === 'use_item'
        ? { itemId: this.trackers.getCharacter(this.playerId)!.inventory[0]?.itemId ?? '' }
        : {};
    const result = this.pipeline.execute({
      txId: `self-${this.events.getLastSeq() + 1}-${action}`,
      idempotencyKey: `self-${this.events.getLastSeq() + 1}-${action}`,
      actorId: this.playerId,
      tool: action,
      args,
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (result.status !== 'committed') {
      this.pushFeed('system', result.reason ?? `Could not ${action.replaceAll('_', ' ')}.`);
      return false;
    }
    if (action === 'end_conversation') {
      this.interaction.endConversation();
      for (const id of this.followDecisions) this.interaction.endFollow(id, 'dismiss');
      this.followDecisions.clear();
    }
    else if (action === 'change_outfit') {
      const player = this.trackers.getCharacter(this.playerId)!;
      player.outfit = 'casual'; player.version += 1; this.trackers.setCharacter(player);
    }
    if (duration > 0) this.advanceBySimulationMinutes(duration);
    this.pushFeed('action', action === 'end_conversation' ? 'Conversation ended.' : `You ${action.replaceAll('_', ' ')}${duration ? ` (${duration} simulated minutes).` : '.'}`);
    return true;
  }

  /**
   * Sleep-to-sleep cycle: summarize each character's witnessed day, validate
   * cited facts, commit the bank entry BEFORE archiving verbatim events, then
   * advance to the chosen wake time. Significant+ events are never archived.
   */
  sleepPlayer(wakeAtSimMinutes?: number): boolean {
    const player = this.trackers.getCharacter(this.playerId);
    if (!player || player.status === 'asleep') return false;

    const current = this.clock.getSimMinutes();
    const allCharacters = this.trackers.getAllCharacters();
    for (const tracker of allCharacters) {
      const witnessed = this.events
        .getWitnessedBy(tracker.characterId)
        .filter((event) => !this.events.isArchived(event.seq))
        .slice(-20);
      if (!this.memory.canSummarize(tracker.characterId, current)) continue;
      const summary = witnessed.length
        ? witnessed.map((event) => event.summary).join(' | ').slice(0, 600)
        : `${tracker.characterId} spent a quiet day.`;
      const banks = this.memory.getBanks(tracker.characterId);
      const dailyCount = banks.filter((b) => b.tier === 'daily').length;
      const weeklyCount = banks.filter((b) => b.tier === 'weekly').length;
      const tier: MemoryBankEntry['tier'] =
        dailyCount > 0 && dailyCount % 7 === 0
          ? weeklyCount > 0 && weeklyCount % 4 === 0 ? 'monthly' : 'weekly'
          : 'daily';
      this.memory.commitAndArchive(
        {
          id: `mem-${tracker.characterId}-${Math.floor(current)}`,
          tier,
          characterId: tracker.characterId,
          summary,
          createdAtSimMinutes: current,
          sourceEventSeqs: witnessed.map((event) => event.seq)
        },
        current,
        () => this.events.archive(witnessed.map((event) => event.seq))
      );

      const facts = witnessed.flatMap((event) => {
        const raw = event.payload['fact'];
        if (!raw || typeof raw !== 'object') return [];
        const fact = raw as Record<string, unknown>;
        return [{
          kind: (fact['kind'] as 'promise' | 'secret' | 'relationship_change') ?? 'secret',
          subjectId: String(fact['subjectId'] ?? ''),
          summary: String(fact['summary'] ?? ''),
          sourceEventSeq: Number(fact['sourceEventSeq'] ?? event.seq)
        }];
      });
      const validated = validateExtractedFacts(facts, this.events.getAll());
      for (const fact of validated.accepted) {
        if (fact.kind !== 'relationship_change') continue;
        this.relationshipHistory.push({
          characterId: tracker.characterId,
          targetId: fact.subjectId,
          summary: fact.summary,
          sourceEventSeq: fact.sourceEventSeq,
          simMinutes: current
        });
      }
    }

    const sleepResult = this.pipeline.execute({
      txId: `sleep-${current}`,
      idempotencyKey: `sleep-${current}`,
      actorId: this.playerId,
      tool: 'sleep',
      args: {},
      simMinutes: current,
      isPlayer: true
    });
    if (sleepResult.status !== 'committed') {
      this.pushFeed('system', sleepResult.reason ?? 'Could not sleep.');
      return false;
    }

    const wakeAt = wakeAtSimMinutes ?? current + 480;
    const advance = Math.max(0, wakeAt - this.clock.getSimMinutes());
    if (advance > 0) this.advanceBySimulationMinutes(advance);
    // All-asleep fast-forward: if nobody is awake, push to the requested wake time.
    const awake = this.trackers.getAllCharacters().some((tracker) => tracker.status !== 'asleep');
    if (!awake && wakeAtSimMinutes !== undefined) this.clock.advanceSimMinutes(Math.max(0, wakeAt - this.clock.getSimMinutes()));

    const wakeResult = this.pipeline.execute({
      txId: `wake-${Math.floor(this.clock.getSimMinutes())}`,
      idempotencyKey: `wake-${Math.floor(this.clock.getSimMinutes())}`,
      actorId: this.playerId,
      tool: 'wake',
      args: {},
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (wakeResult.status === 'committed') {
      for (const id of this.followDecisions) this.interaction.setFollow(id, 'following');
    }
    this.pushFeed('system', `You slept until ${this.clock.format().time}.`);
    return true;
  }

  /** Rate-limited manual wake of a sleeping character (default 1 per sim hour). */
  forceWake(characterId: string): boolean {
    const tracker = this.trackers.getCharacter(characterId);
    const now = this.clock.getSimMinutes();
    if (!tracker || tracker.status !== 'asleep' || characterId === this.playerId) return false;
    const last = this.lastForceWakeAt.get(characterId);
    if (last !== undefined && now - last < 60) return false;
    const result = this.pipeline.execute({
      txId: `force-wake-${Math.floor(now)}-${characterId}`,
      idempotencyKey: `force-wake-${Math.floor(now)}-${characterId}`,
      actorId: characterId,
      tool: 'wake',
      args: { forced: true },
      simMinutes: now
    });
    if (result.status !== 'committed') return false;
    this.lastForceWakeAt.set(characterId, now);
    this.pushFeed('system', `${characterId} was woken by the player.`);
    return true;
  }

  /**
   * Records a cited qualitative relationship change. Rejects citations to
   * non-existent events and keeps a separate structured history.
   */
  recordRelationshipChange(characterId: string, targetId: string, summary: string, sourceEventSeq: number): boolean {
    const result = validateExtractedFacts(
      [{ kind: 'relationship_change', subjectId: targetId, summary, sourceEventSeq }],
      this.events.getAll()
    );
    if (result.accepted.length === 0) return false;
    const tracker = this.trackers.getCharacter(characterId);
    if (!tracker) return false;
    const existing = tracker.relationships[targetId];
    tracker.relationships[targetId] = {
      summary: existing ? `${existing.summary}; ${summary}` : summary,
      tags: existing?.tags ?? []
    };
    tracker.version += 1;
    this.trackers.setCharacter(tracker);
    const record: RelationshipHistoryRecord = {
      characterId,
      targetId,
      summary,
      sourceEventSeq,
      simMinutes: this.clock.getSimMinutes()
    };
    this.relationshipHistory.push(record);
    this.persistence.saveRelationshipHistory(record);
    return true;
  }

  /** FTS-style text retrieval over banked summaries and stored events. */
  searchMemories(query: string, characterId = this.playerId): MemoryBankEntry[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return this.memory.getBanks(characterId).filter((entry) => entry.summary.toLowerCase().includes(needle));
  }

  getLocalSimMinutes(locationId: string): number { return this.localClocks.getLocalMinutes(locationId); }

  getFollowDecisionIds(): string[] { return [...this.followDecisions]; }

  debugPerformCharacterAction(characterId: string, description: string): boolean {
    const actor = this.trackers.getCharacter(characterId);
    if (!actor || actor.characterId === this.playerId || actor.inTransit || !description.trim()) return false;
    const sequence = this.events.getLastSeq() + 1;
    const result = this.pipeline.execute({
      txId: `debug-action-${sequence}`,
      idempotencyKey: `debug-action-${sequence}-${characterId}`,
      actorId: characterId,
      tool: 'do_here',
      args: { description: description.trim(), debugControlled: true },
      simMinutes: this.clock.getSimMinutes()
    });
    if (result.status !== 'committed') return false;
    this.pushFeed('system', `Debug control: ${result.event?.summary ?? `${characterId} acted.`}`);
    return true;
  }

  respondToFollowDecision(characterId: string, decision: 'follow' | 'decline'): boolean {
    if (!this.followDecisions.has(characterId)) return false;
    this.followDecisions.delete(characterId);
    const tracker = this.trackers.getCharacter(characterId);
    const result = this.pipeline.execute({ txId: `follow-${this.events.getLastSeq() + 1}`, idempotencyKey: `follow-${this.events.getLastSeq() + 1}-${characterId}`, actorId: this.playerId, tool: 'decide_follow', args: { characterId, decision }, simMinutes: this.clock.getSimMinutes(), isPlayer: true });
    if (result.status !== 'committed') return false;
    if (decision === 'follow' && tracker && tracker.locationId === this.getPlayerLocationId() && !tracker.inTransit) {
      tracker.status = 'following'; tracker.version += 1; this.trackers.setCharacter(tracker);
      this.interaction.setFollow(characterId, 'following');
    } else if (decision === 'decline') {
      this.interaction.endFollow(characterId, 'refusal');
    }
    this.pushFeed('system', `${characterId} ${decision === 'follow' ? 'agreed to follow you.' : 'declined to follow.'}`);
    return true;
  }

  proposeFollow(characterId: string): boolean {
    const tracker = this.trackers.getCharacter(characterId);
    if (!tracker || tracker.locationId !== this.getPlayerLocationId() || tracker.inTransit || tracker.status === 'asleep') return false;
    this.followDecisions.add(characterId);
    const result = this.pipeline.execute({ txId: `follow-${this.events.getLastSeq() + 1}`, idempotencyKey: `follow-${this.events.getLastSeq() + 1}-${characterId}-propose`, actorId: this.playerId, tool: 'decide_follow', args: { characterId, decision: 'proposed' }, simMinutes: this.clock.getSimMinutes(), isPlayer: true });
    if (result.status !== 'committed') { this.followDecisions.delete(characterId); return false; }
    this.pushFeed('system', `${characterId} is deciding whether to follow you.`);
    return true;
  }

  recordContextAction(tool: 'knock' | 'move_within_room' | 'do_here', args: Record<string, unknown> = {}): boolean {
    let pipelineArgs = { ...args };
    let narration: string | undefined;

    if (tool === 'do_here') {
      const locationId = this.getPlayerLocationId();
      const location = this.world.getLocation(locationId);
      const population = this.trackers.getLocation(locationId)?.population ?? 0;
      const resolution = resolveNarration({
        description: String(args['description'] ?? ''),
        locationId,
        locationName: location?.name ?? locationId,
        presentCharacterIds: (this.trackers.getLocation(locationId)?.occupants ?? []).filter(
          (id) => id !== this.playerId
        ),
        namelessCharacters: this.narratorRoster.getVisibleAtLocation(locationId, population),
        simMinutes: this.clock.getSimMinutes()
      });
      narration = resolution.narration;
      pipelineArgs = { ...args, summary: resolution.eventSummary, visibleTo: resolution.visibleTo };
    }

    const result = this.pipeline.execute({
      txId: `context-${this.events.getLastSeq() + 1}`,
      idempotencyKey: `context-${this.events.getLastSeq() + 1}-${tool}-${JSON.stringify(args)}`,
      actorId: this.playerId,
      tool,
      args: pipelineArgs,
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (result.event) this.dispatchToWakeful(result.event);
    if (result.status === 'committed' && narration) {
      this.pushFeed('narrator', narration);
    } else {
      this.pushFeed('system', result.event?.summary ?? result.reason ?? 'Action failed.');
    }
    return result.status === 'committed';
  }

  getPlayerLocationId(): string {
    return this.trackers.getCharacter(this.playerId)!.locationId;
  }

  getAvailableExits(): Array<{ toLocationId: string; travelMinutes: number }> {
    return this.world
      .getOutboundConnections(this.getPlayerLocationId())
      .map((c) => ({ toLocationId: c.toLocationId, travelMinutes: c.connection.travelMinutes }));
  }

  movePlayer(toLocationId: string): boolean {
    const res = this.pipeline.execute({
      txId: `move-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      idempotencyKey: `move-${this.clock.getSimMinutes()}-${toLocationId}-${this.events.getLastSeq()}`,
      actorId: this.playerId,
      tool: 'move',
      args: { toLocationId },
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (res.status === 'committed') {
      if (res.event) this.dispatchToWakeful(res.event);
      this.pushFeed('action', `Moved to ${toLocationId}.`);
      return true;
    }
    this.pushFeed('system', res.reason ?? 'Cannot move there.');
    return false;
  }

  /**
   * Commits speech as a witnessed `talk` event. Costs 0 simulated time, but every
   * line still goes through the engine so nearby characters can perceive it.
   */
  speak(
    characterId: string,
    text: string,
    targetCharacterId?: string,
    options?: { isReaction?: boolean }
  ): FeedItem {
    const seq = this.events.getLastSeq() + 1;
    const result = this.pipeline.execute({
      txId: `talk-${seq}-${characterId}`,
      idempotencyKey: `talk-${seq}-${characterId}-${targetCharacterId ?? 'room'}-${text}`,
      actorId: characterId,
      tool: 'talk',
      args: { text, targetCharacterId, isReaction: options?.isReaction === true },
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: characterId === this.playerId
    });
    if (result.status === 'rejected') {
      return this.pushFeed('system', result.reason ?? 'Speech could not be heard.');
    }
    if (result.event) this.dispatchToWakeful(result.event);
    return this.pushFeed('dialogue', text, characterId);
  }

  /** Player speech costs 0 simulated time. */
  say(text: string, targetCharacterId?: string): FeedItem {
    const playerText = this.speak(this.playerId, text, targetCharacterId);
    if (targetCharacterId && this.settings.noLlmMode) {
      const loc = this.world.getLocation(this.getPlayerLocationId());
      const reply = generateNoLlmReply({
        characterName: targetCharacterId,
        locationName: loc?.name ?? this.getPlayerLocationId(),
        timeLabel: this.clock.format().time,
        userInput: text
      });
      this.speak(targetCharacterId, reply, this.playerId);
    }
    return playerText;
  }

  giveItem(toCharacterId: string, itemId: string, quantity = 1): boolean {
    const res = this.pipeline.execute({
      txId: `give-${this.events.getLastSeq() + 1}`,
      idempotencyKey: `give-${this.events.getLastSeq() + 1}-${toCharacterId}-${itemId}`,
      actorId: this.playerId,
      tool: 'give_item',
      args: { toCharacterId, itemId, quantity },
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (res.event) this.dispatchToWakeful(res.event);
    this.pushFeed(res.status === 'committed' ? 'action' : 'system', res.event?.summary ?? res.reason ?? 'Failed.');
    return res.status === 'committed';
  }

  interactObject(objectId: string, action = 'use'): boolean {
    const locationId = this.getPlayerLocationId();
    const location = this.world.getLocation(locationId);
    if (!location || !location.objects.some((object, index) => (object.id ?? String(index)) === objectId)) {
      this.pushFeed('system', `There is no ${objectId} here to interact with.`);
      return false;
    }
    const result = this.pipeline.execute({
      txId: `object-${this.events.getLastSeq() + 1}`,
      idempotencyKey: `object-${this.events.getLastSeq() + 1}-${objectId}-${action}`,
      actorId: this.playerId,
      tool: 'interact_object',
      args: { objectId, action },
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (result.status === 'committed' && action === 'use') {
      const state = this.trackers.getLocation(locationId)!;
      state.objectStates[objectId] = 'used';
      this.trackers.setLocation(state);
    }
    this.pushFeed(result.status === 'committed' ? 'action' : 'system', result.event?.summary ?? result.reason ?? 'Object interaction failed.');
    return result.status === 'committed';
  }

  makeAppointment(participantId: string, date: string, time: string, locationId: string, note: string): boolean {
    const participant = this.trackers.getCharacter(participantId);
    if (!participant || participantId === this.playerId) {
      this.pushFeed('system', 'Choose a known character as the appointment participant.');
      return false;
    }
    if (!this.world.getLocation(locationId)) {
      this.pushFeed('system', 'Choose a location in this world for the appointment.');
      return false;
    }
    if (!note.trim()) {
      this.pushFeed('system', 'Add a short note describing the appointment.');
      return false;
    }
    if (!Number.isFinite(Date.parse(`${date}T${time}:00`))) {
      this.pushFeed('system', 'Choose a valid appointment date and time.');
      return false;
    }
    const appointment = parseAppointment({
      id: `appointment-${this.events.getLastSeq() + 1}`,
      date,
      time,
      locationId,
      participantIds: [this.playerId, participantId],
      note: note.trim(),
      status: 'scheduled'
    });
    const result = this.pipeline.execute({
      txId: `appointment-${this.events.getLastSeq() + 1}`,
      idempotencyKey: `appointment-${appointment.id}`,
      actorId: this.playerId,
      tool: 'make_appointment',
      args: appointment as unknown as Record<string, unknown>,
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    if (result.status !== 'committed') {
      this.pushFeed('system', result.reason ?? 'Appointment could not be created.');
      return false;
    }
    this.appointments.push(appointment);
    this.pushFeed('action', `Appointment set with ${participantId} for ${date} at ${time} in ${locationId}.`);
    return true;
  }

  getVisibleEvents(): SimEvent[] {
    return this.events.getWitnessedBy(this.playerId);
  }

  // ── Saves, branching & quick snapshots (T4-04) ─────────────────────────────

  serializeState(): SerializedWorldState {
    const banks: Record<string, MemoryBankEntry[]> = {};
    for (const tracker of this.trackers.getAllCharacters()) {
      banks[tracker.characterId] = this.memory.getBanks(tracker.characterId);
    }
    return {
      clock: this.clock.getState(),
      prng: this.rng.getState(),
      events: this.events.getAll().map((event) => structuredClone(event)),
      archivedSeqs: this.events.getArchivedSeqs(),
      characterTrackers: this.trackers.getAllCharacters(),
      locationTrackers: this.trackers.getAllLocations(),
      world: this.world.snapshot(),
      schedules: this.scheduleRunner.getSchedules(),
      appointments: structuredClone(this.appointments),
      feed: structuredClone(this.feed),
      banks,
      relationshipHistory: structuredClone(this.relationshipHistory)
    };
  }

  restoreState(state: SerializedWorldState): void {
    this.clock = SimClock.fromState(state.clock);
    this.rng = SeededRng.fromState(state.prng);
    this.events.restore(state.events, state.archivedSeqs);
    for (const tracker of state.characterTrackers) this.trackers.setCharacter(tracker);
    for (const tracker of state.locationTrackers) this.trackers.setLocation(tracker);
    this.world = new WorldGraph(state.world.locations, state.world.connections);
    for (const arrival of state.world.arrivals) {
      this.world.scheduleArrival(
        arrival.characterId,
        arrival.fromLocationId,
        arrival.toLocationId,
        arrival.departureSimMinutes,
        arrival.arrivalSimMinutes,
        Math.max(0, arrival.arrivalSimMinutes - arrival.departureSimMinutes)
      );
    }
    this.pipeline = new TurnTransactionPipeline({
      tools: this.tools,
      world: this.world,
      trackers: this.trackers,
      events: this.events
    });
    this.scheduleRunner.restoreSchedules(state.schedules);
    this.appointments.length = 0;
    this.appointments.push(...structuredClone(state.appointments));
    this.feed.length = 0;
    this.feed.push(...structuredClone(state.feed));
    for (const entries of Object.values(state.banks)) this.memory.restoreBanks(entries);
    this.relationshipHistory.length = 0;
    this.relationshipHistory.push(...structuredClone(state.relationshipHistory));
  }

  saveGame(id: string, name: string): string {
    const state = this.serializeState();
    for (const event of state.events) this.persistence.appendEvent(event);
    for (const tracker of state.characterTrackers) this.persistence.saveTracker(tracker);
    for (const appointment of state.appointments) this.persistence.saveAppointment(appointment);
    for (const record of state.relationshipHistory) this.persistence.saveRelationshipHistory(record);
    const slot = this.branches.createBranch(id, name, this.currentSaveId, {
      clockState: state.clock,
      prngState: state.prng,
      lastEventSeq: this.events.getLastSeq()
    }, state);
    this.currentSaveId = slot.id;
    return slot.id;
  }

  loadGame(id: string): boolean {
    const slot = this.branches.loadBranch(id, () => {
      this.interaction.endConversation();
      for (const callId of this.interaction.getPendingDecisions()) {
        this.interaction.resolveDecision(callId.id, 'dismiss');
      }
    });
    if (!slot) return false;
    const state = slot.stateJson
      ? (JSON.parse(slot.stateJson) as SerializedWorldState)
      : this.serializeState();
    this.restoreState(state);
    this.currentSaveId = slot.id;
    this.pushFeed('system', `Loaded save "${slot.name}".`);
    return true;
  }

  /** Snapshot taken before a user interaction so a single reply can be regenerated on a new branch. */
  quickSnapshot(): string | null {
    const state = this.serializeState();
    const slot = this.branches.createQuickSnapshot(this.currentSaveId, {
      clockState: state.clock,
      prngState: state.prng,
      lastEventSeq: this.events.getLastSeq()
    }, state);
    return slot.id;
  }

  listSaves() {
    return [...this.branches.getChildren(this.currentSaveId ?? 'root')];
  }

  // ── Card Library Methods (T5-01) ──────────────────────────────────────────

  /** Import a card into the library. Returns the card ID. */
  importCard(raw: Record<string, unknown>, options?: { userName?: string }): string {
    const { importSillyTavernCard } = require('@rpg-sim/card-importer');
    const card = importSillyTavernCard(raw, options);
    const id = `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    (card as Record<string, unknown>).id = id;
    this.cards.push(card);
    this.selectedCardId = id;
    this.pushFeed('system', `Imported card "${card.name}" with ${card.warnings.length} warning(s).`);
    return id;
  }

  /** Select a card by ID. */
  selectCard(cardId: string): ImportedCharacterCard | undefined {
    this.selectedCardId = cardId;
    return this.cards.find((c) => c.id === cardId);
  }

  /** Get the currently selected card. */
  getSelectedCard(): ImportedCharacterCard | undefined {
    return this.cards.find((c) => c.id === this.selectedCardId);
  }

  /** Get all cards. */
  getAllCards(): ImportedCharacterCard[] {
    return [...this.cards];
  }

  /** Delete a card by ID. */
  deleteCard(cardId: string): boolean {
    const idx = this.cards.findIndex((c) => c.id === cardId);
    if (idx === -1) return false;
    const card = this.cards[idx]!;
    this.cards.splice(idx, 1);
    if (this.selectedCardId === cardId) this.selectedCardId = this.cards[0]?.id ?? null;
    this.pushFeed('system', `Deleted card "${card.name}".`);
    return true;
  }

  /** Update a card section. */
  updateCardSection(cardId: string, section: string, value: string): boolean {
    const card = this.cards.find((c) => c.id === cardId);
    if (!card) return false;
    (card as unknown as Record<string, unknown>)[section] = value;
    this.pushFeed('system', `Updated "${section}" for "${card.name}".`);
    return true;
  }

  /** Generate a Magic Wand review for a card. */
  generateCardReview(cardId: string): { diffs: Array<{ field: string; original: string; suggested: string; reason: string }>; llmSuggestion: string } | undefined {
    const card = this.cards.find((c) => c.id === cardId);
    if (!card) return undefined;

    const diffs: Array<{ field: string; original: string; suggested: string; reason: string }> = [];
    let llmSuggestion = '';

    // Review user-control warnings
    for (const warning of card.warnings) {
      if (warning.code === 'USER_CONTROL_INSTRUCTION' && warning.excerpt) {
        const suggested = warning.excerpt
          .replace(/describe how \{\{user\}\}/gi, 'describe how the character perceives the user')
          .replace(/speak for \{\{user\}\}/gi, 'speak only as the character')
          .replace(/control \{\{user\}\}/gi, 'react to the user\'s actions')
          .replace(/\{\{user\}\}\s+(feels|decides|says|walks|thinks|acts)/gi, 'the user $1')
          .replace(/you\s+(feel|decide|say|think|act)\s+for\s+(the\s+)?user/gi, 'the user $1');

        diffs.push({
          field: warning.field,
          original: warning.excerpt,
          suggested,
          reason: `Replace user-controlling instruction with character-perspective alternative.`
        });
      }
    }

    // Review unresolved macros
    for (const warning of card.warnings) {
      if (warning.code === 'UNRESOLVED_MACRO' && warning.excerpt) {
        const suggested = warning.excerpt.replace(/\{\{[^{}]+\}\}/g, '[unresolved]');
        diffs.push({
          field: warning.field,
          original: warning.excerpt,
          suggested,
          reason: 'Mark unresolved macros for manual resolution.'
        });
      }
    }

    llmSuggestion = diffs.length > 0
      ? `Found ${diffs.length} suggestion(s) to improve card fidelity and safety. Review each diff below.`
      : 'Card looks clean! No suggestions needed.';

    return { diffs, llmSuggestion };
  }

  /** Apply accepted diffs to a card. */
  applyCardDiffs(cardId: string, diffs: Array<{ field: string; original: string; suggested: string; reason: string; accepted?: boolean }>): ImportedCharacterCard | undefined {
    const card = this.cards.find((c) => c.id === cardId);
    if (!card) return undefined;

    for (const diff of diffs) {
      if (diff.accepted) {
        const field = diff.field;
        const current = (card as unknown as Record<string, unknown>)[field] as string;
        if (typeof current === 'string') {
          (card as unknown as Record<string, unknown>)[field] = current.replace(diff.original, diff.suggested);
        }
      }
    }

    // Re-scan for warnings after applying diffs
    const updated = importSillyTavernCard(card.originalCopy as Record<string, unknown>, { userName: 'Player' });
    (updated as unknown as Record<string, unknown>).id = cardId;
    const idx = this.cards.findIndex((c) => c.id === cardId);
    if (idx !== -1) this.cards[idx] = updated;

    return updated;
  }

  private pushFeed(kind: FeedItem['kind'], text: string, speaker?: string): FeedItem {
    const item: FeedItem = {
      id: `feed-${this.feed.length + 1}`,
      kind,
      speaker,
      text,
      timeLabel: this.clock.format().time
    };
    this.feed.push(item);
    return item;
  }

  private tickSchedules(): void {
    const now = this.clock.getState();
    const date = this.clock.format().date;
    const results = this.scheduleRunner.tick(date, now.simMinutes, this.pipeline, this.trackers);
    for (const result of results) {
      if (result.status === 'committed' && result.event) {
        this.dispatchToWakeful(result.event);
        this.pushFeed('action', result.event.summary, result.event.participants[0]);
      }
      else if (result.status === 'rejected') {
        const characterId = result.txId.match(/(char_[^:]+):/)?.[1];
        if (characterId) {
          this.interaction.raiseDecision({
            id: `due-${result.txId}`,
            kind: 'schedule_due',
            characterId,
            summary: result.reason ?? 'Scheduled action is blocked.',
            options: ['stay', 'leave', 'wait']
          });
        }
        this.pushFeed('system', `Scheduled action rejected: ${result.reason ?? 'invalid action'}`);
      }
    }
  }
}
