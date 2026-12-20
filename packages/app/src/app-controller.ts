import { parseAppointment, type Appointment, type DailySchedule, type WorldPackage } from '@rpg-sim/content-schemas';
import {
  EventLog,
  SimClock,
  ToolRegistry,
  TrackerStore,
  TurnTransactionPipeline,
  WorldGraph,
  LocalClockManager,
  ZeroLlmScheduleRunner,
  type ClockSpeed,
  type SimEvent
} from '@rpg-sim/sim-core';
import { generateNoLlmReply } from '@rpg-sim/llm-adapters';

export interface FeedItem {
  id: string;
  kind: 'narrator' | 'dialogue' | 'action' | 'system';
  speaker?: string;
  text: string;
  timeLabel: string;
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
  readonly clock: SimClock;
  readonly world: WorldGraph;
  readonly trackers: TrackerStore;
  readonly events: EventLog;
  readonly tools: ToolRegistry;
  readonly pipeline: TurnTransactionPipeline;
  readonly playerId = 'player';
  readonly feed: FeedItem[] = [];
  readonly appointments: Appointment[] = [];
  readonly localClocks: LocalClockManager;
  readonly scheduleRunner = new ZeroLlmScheduleRunner();
  private readonly followDecisions = new Set<string>();
  settings: PlayableAppSettings;

  constructor(worldDef: WorldPackage, settings?: Partial<PlayableAppSettings>) {
    this.clock = new SimClock({ startDate: '2026-12-20', simMinutes: 480, speed: 1 });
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

  performSelfAction(action: 'eat' | 'sleep' | 'change_outfit' | 'use_item' | 'wait' | 'end_conversation'): boolean {
    const duration = action === 'sleep' ? 480 : action === 'eat' ? 20 : action === 'wait' ? 10 : action === 'end_conversation' ? 0 : 5;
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
    if (action === 'end_conversation') this.followDecisions.clear();
    else if (action === 'change_outfit') {
      const player = this.trackers.getCharacter(this.playerId)!;
      player.outfit = 'casual'; player.version += 1; this.trackers.setCharacter(player);
    }
    if (duration > 0) this.advanceBySimulationMinutes(duration);
    this.pushFeed('action', action === 'end_conversation' ? 'Conversation ended.' : `You ${action.replaceAll('_', ' ')}${duration ? ` (${duration} simulated minutes).` : '.'}`);
    return true;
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
    const result = this.pipeline.execute({
      txId: `context-${this.events.getLastSeq() + 1}`,
      idempotencyKey: `context-${this.events.getLastSeq() + 1}-${tool}-${JSON.stringify(args)}`,
      actorId: this.playerId,
      tool,
      args,
      simMinutes: this.clock.getSimMinutes(),
      isPlayer: true
    });
    this.pushFeed(result.status === 'committed' ? 'action' : 'system', result.event?.summary ?? result.reason ?? 'Action failed.');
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
      this.pushFeed('action', `Moved to ${toLocationId}.`);
      return true;
    }
    this.pushFeed('system', res.reason ?? 'Cannot move there.');
    return false;
  }

  /** Player speech costs 0 simulated time. */
  say(text: string, targetCharacterId?: string): FeedItem {
    const playerText = this.pushFeed('dialogue', text, this.playerId);
    const loc = this.world.getLocation(this.getPlayerLocationId());
    if (targetCharacterId && this.settings.noLlmMode) {
      const reply = generateNoLlmReply({
        characterName: targetCharacterId,
        locationName: loc?.name ?? this.getPlayerLocationId(),
        timeLabel: this.clock.format().time,
        userInput: text
      });
      this.pushFeed('dialogue', reply, targetCharacterId);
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
      if (result.status === 'committed' && result.event) this.pushFeed('action', result.event.summary, result.event.participants[0]);
      else if (result.status === 'rejected') this.pushFeed('system', `Scheduled action rejected: ${result.reason ?? 'invalid action'}`);
    }
  }
}
