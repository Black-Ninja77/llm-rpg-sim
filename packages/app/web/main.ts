import { parseEndpointProfile, parseScheduleYaml, parseWorldPackage, type DailySchedule, type WorldPackage, type ShareablePreset, type LocationDef, type ConnectionDef, type LorebookEntry, exportWorldPackageJson, importWorldPackageJson, exportPresetJson, importPresetJson } from '@rpg-sim/content-schemas';
import { validateWorldPackage, type WorldValidationIssue } from '@rpg-sim/sim-core';
import { PlayableAppController } from '../src/app-controller.js';
import { formatSimTime } from '@rpg-sim/sim-core';
import { computeDeterministicSceneLayout, type SceneTokenInput } from '../src/scene-layout.js';
import { inspectCharacterInObserverMode } from '../src/observer-mode.js';
import { buildCacheOrderedPrompt, generateSceneImageAsync, OpenAiCompatibleAdapter, PriorityCallScheduler } from '@rpg-sim/llm-adapters';
import { DEFAULT_UI_LAYOUT, parseUiLayoutPreferences, serializeUiLayoutPreferences, type UiLayoutPreferences } from '../src/layout-persistence.js';
import { estimateTokensPerSimDay } from '../src/observability.js';
import { prunePromptLogs } from '../src/prompt-log-retention.js';
import { importSillyTavernCard, importSillyTavernPng, type ImportedCharacterCard } from '@rpg-sim/card-importer';

declare global {
  interface Window {
    rpgDesktop?: {
      getWorld(): Promise<unknown>;
      getSchedules(): Promise<Array<{ content: string }>>;
      secureStorageAvailable(): Promise<boolean>;
      getApiKey(): Promise<string>;
      setApiKey(apiKey: string): Promise<boolean>;
      getAppointments(): Promise<Array<{ id: string; date: string; time: string; locationId: string; participantIds: string[]; note: string; priority: number; status: 'scheduled' | 'completed' | 'missed' | 'cancelled' }>>;
      saveAppointment(appointment: { id: string; date: string; time: string; locationId: string; participantIds: string[]; note: string; priority: number; status: 'scheduled' | 'completed' | 'missed' | 'cancelled' }): Promise<boolean>;
    };
  }
}

type CharacterDef = Record<string, unknown>;
const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing UI element #${id}`);
  return element as T;
};
const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

let world: WorldPackage;
let dailySchedules = new Map<string, DailySchedule>();
let app: PlayableAppController;
let mode: 'say' | 'do' = 'say';
let selectedTarget = '';
let visitSeed = 1;
let observer = false;
let showThinks = false;
let observerInspectorTab: 'activity' | 'tracker' | 'schedule' | 'memory' | 'appointments' = 'activity';
let observerLocationId = '';
let arrivingPlayer = false;
let layoutPreferences = loadLayoutPreferences();
interface PromptInspectorEntry { id: string; at: number; endpoint: string; model: string; character: string; prompt: string; response: string; status: string; }
const PROMPT_LOG_KEY = 'rpg-sim-prompt-inspector';
const PROMPT_RETENTION_KEY = 'rpg-sim-prompt-retention-days';
let promptRetentionDays: 1 | 7 | 30 = (() => {
  try { const value = Number(localStorage.getItem(PROMPT_RETENTION_KEY)); return value === 1 || value === 30 ? value : 7; }
  catch { return 7; }
})();
const promptScheduler = new PriorityCallScheduler();
const pendingCallIds = new Set<string>();
const pendingCatchUps = new Set<string>();
const promptJobs = new Map<string, () => Promise<void>>();
const activeCallsByScene = new Map<string, number>();
let activeGenerationId = '';
let sessionApiKey = '';
interface CardLibraryEntry { id: string; card: ImportedCharacterCard; }
type EditableCardFields = Pick<ImportedCharacterCard, 'name' | 'description' | 'personality' | 'scenario' | 'firstMes' | 'mesExample' | 'systemPrompt' | 'postHistoryInstructions' | 'tags' | 'appearanceTags' | 'homeLocationId' | 'scheduleHints'>;
const CARD_LIBRARY_KEY = 'rpg-sim-card-library';
let cardLibrary: CardLibraryEntry[] = loadCardLibrary();
let activeCardId = '';
let pendingCardSuggestion: Partial<EditableCardFields> | null = null;
let inspectorShowingObject = false;

// ── World Builder State (T5-02) ──────────────────────────────────────────────
let worldBuilderOpen = false;
let worldBuilderRevision = 1;
let selectedWorldLocationId = '';
let selectedWorldConnectionId = '';
let selectedWorldLorebookId = '';
let editingLocation: typeof world.locations[number] | null = null;
let editingConnection: typeof world.connections[number] | null = null;
let editingLorebook: typeof world.lorebook[number] | null = null;
let pendingWorldChanges: Partial<WorldPackage> | null = null;
const nodePositions = new Map<string, { x: number; y: number }>();

// ── Draft Generation State (T5-03) ───────────────────────────────────────────
interface WorldDraft {
  locations: Array<Partial<LocationDef> & { id: string; name: string }>;
  connections: Array<Partial<ConnectionDef> & { id: string }>;
  lorebook: Array<Partial<LorebookEntry> & { id: string }>;
}

let worldDraft: WorldDraft | null = null;

// ── Preset State ─────────────────────────────────────────────────────────────
let currentPreset: ShareablePreset | null = null;

function loadCardLibrary(): CardLibraryEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(CARD_LIBRARY_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((entry): entry is CardLibraryEntry => Boolean(entry && typeof entry === 'object' && typeof (entry as CardLibraryEntry).id === 'string' && (entry as CardLibraryEntry).card && typeof (entry as CardLibraryEntry).card.name === 'string')) : [];
  } catch { return []; }
}

function saveCardLibrary(): void {
  try { localStorage.setItem(CARD_LIBRARY_KEY, JSON.stringify(cardLibrary)); }
  catch { $('card-import-status').textContent = 'Browser storage is full; the card could not be saved.'; }
}

function selectedLibraryCard(): CardLibraryEntry | undefined { return cardLibrary.find((entry) => entry.id === activeCardId); }

function renderCardLibrary(): void {
  const list = $('card-library-list') as HTMLSelectElement;
  list.innerHTML = cardLibrary.map((entry) => `<option value="${escapeHtml(entry.id)}">${escapeHtml(entry.card.name)}</option>`).join('') || '<option value="">No saved cards</option>';
  list.value = activeCardId;
  const entry = selectedLibraryCard();
  const card = entry?.card;
  for (const control of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-card-field]')) {
    const key = control.dataset.cardField!;
    const value = card?.[key as keyof ImportedCharacterCard];
    control.value = Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '';
    control.disabled = !card;
  }
  $('btn-save-card').toggleAttribute('disabled', !card);
  $('card-warning-list').innerHTML = card?.warnings.map((warning) => `<div class="card-warning ${warning.code === 'USER_CONTROL_INSTRUCTION' ? 'warning-strong' : ''}"><strong>${escapeHtml(warning.code)}</strong> · ${escapeHtml(warning.message)}${warning.excerpt ? `<pre>${escapeHtml(warning.excerpt)}</pre>` : ''}</div>`).join('') ?? '';
  $('card-original-copy').textContent = card ? JSON.stringify(card.originalCopy, null, 2) : '';
  $('btn-magic-card').removeAttribute('disabled');
  if (!pendingCardSuggestion) $('card-magic-preview').classList.add('hidden');
}

function readPromptLogs(): PromptInspectorEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PROMPT_LOG_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((entry): entry is PromptInspectorEntry => Boolean(entry && typeof entry === 'object' && typeof (entry as PromptInspectorEntry).at === 'number' && typeof (entry as PromptInspectorEntry).prompt === 'string' && typeof (entry as PromptInspectorEntry).response === 'string'));
    const retained = prunePromptLogs(valid, Date.now(), promptRetentionDays);
    if (retained.length !== parsed.length) localStorage.setItem(PROMPT_LOG_KEY, JSON.stringify(retained));
    return retained;
  } catch { return []; }
}

function savePromptLog(entry: PromptInspectorEntry): void {
  try { localStorage.setItem(PROMPT_LOG_KEY, JSON.stringify([...readPromptLogs(), entry].slice(-200))); } catch { /* Inspector remains optional if browser storage is disabled. */ }
}

function loadLayoutPreferences(): UiLayoutPreferences {
  try {
    const saved = localStorage.getItem('rpg-sim-ui-layout');
    if (saved) return parseUiLayoutPreferences(saved);
  } catch { /* Use defaults when storage is unavailable. */ }
  return window.matchMedia('(max-width: 760px)').matches
    ? { ...DEFAULT_UI_LAYOUT, rosterVisible: false, drawerVisible: false }
    : structuredClone(DEFAULT_UI_LAYOUT);
}

function saveLayoutPreferences(): void {
  try { localStorage.setItem('rpg-sim-ui-layout', serializeUiLayoutPreferences(layoutPreferences)); } catch { /* UI remains usable without storage. */ }
}

function applyLayoutPreferences(): void {
  $('app').classList.toggle('roster-collapsed', !layoutPreferences.rosterVisible);
  $('app').classList.toggle('drawer-collapsed', !layoutPreferences.drawerVisible);
  $('app').classList.toggle('compact-mode', layoutPreferences.compactMode);
  $('app').style.setProperty('--roster-width', `${layoutPreferences.panelWidths.roster}px`);
  $('app').style.setProperty('--drawer-width', `${layoutPreferences.panelWidths.drawer}px`);
  $('btn-roster-toggle').setAttribute('aria-pressed', String(layoutPreferences.rosterVisible));
  $('btn-drawer-toggle').setAttribute('aria-pressed', String(layoutPreferences.drawerVisible));
  $('btn-compact-toggle').setAttribute('aria-pressed', String(layoutPreferences.compactMode));
  $('btn-roster-toggle').classList.toggle('active', layoutPreferences.rosterVisible);
  $('btn-drawer-toggle').classList.toggle('active', layoutPreferences.drawerVisible);
  $('btn-compact-toggle').classList.toggle('active', layoutPreferences.compactMode);
}

function labelFor(id: string): string {
  if (id === 'player') return 'You';
  if (id.startsWith('ambient:')) return 'Unknown person';
  const character = world.characters.find((entry) => String(entry['id']) === id) as CharacterDef | undefined;
  const npc = (world.worldNpcs ?? []).find((entry) => String(entry['id']) === id) as CharacterDef | undefined;
  return String(character?.['name'] ?? character?.['displayName'] ?? npc?.['name'] ?? id);
}

function getWorldNpc(id: string): CharacterDef | undefined {
  return (world.worldNpcs ?? []).find((entry) => String(entry['id']) === id) as CharacterDef | undefined;
}

function getSpriteSource(id: string): string | undefined {
  const definition = world.characters.find((entry) => String(entry['id']) === id) as CharacterDef | undefined ?? getWorldNpc(id);
  const source = definition?.['spriteUrl'] ?? definition?.['avatar'];
  if (typeof source !== 'string') return undefined;
  return /^(?:\.\.?\/|\/assets\/|data:image\/(?:png|jpeg|webp|gif);base64,)[^\s<>"']+$/i.test(source) ? source : undefined;
}

function getViewedLocationId(): string {
  return observer && observerLocationId ? observerLocationId : app.getPlayerLocationId();
}

function timeText(): string {
  const minutes = app.clock.getSimMinutes();
  const date = new Date(`${app.clock.format().date}T00:00:00`);
  return `${date.toLocaleDateString(undefined, { weekday: 'long' })} · ${app.clock.format().date} · ${app.clock.format().time}`;
}

function renderFeed(): void {
  const feed = $('scene-feed');
  const items = observer && observerLocationId
    ? app.events.getAll().filter((entry) => entry.locationId === observerLocationId).map((entry) => ({ id: String(entry.seq), kind: 'system' as const, text: entry.summary, timeLabel: formatSimTime('2026-12-20', entry.simMinutes).time }))
    : app.feed;
  feed.innerHTML = items.map((item) => `<article class="feed-msg ${item.kind}"><div class="feed-meta"><span class="feed-speaker" ${item.speaker ? `data-character="${escapeHtml(item.speaker)}" tabindex="0" role="button"` : ''}>${escapeHtml(item.speaker ? labelFor(item.speaker) : item.kind)}</span><time>${escapeHtml(item.timeLabel)}</time></div><div>${escapeHtml(item.text)}</div></article>`).join('') || '<p class="muted">No recorded events in this location.</p>';
  feed.scrollTop = feed.scrollHeight;
}

function renderRoom(): void {
  const locationId = getViewedLocationId();
  const location = world.locations.find((entry) => entry.id === locationId)!;
  $('scene-title').textContent = location.name;
  $('scene-desc').textContent = location.shortDescription ?? 'A place in Harborview Commons.';
  const exits = app.world.getOutboundConnections(locationId).map((edge) => ({ toLocationId: edge.toLocationId, travelMinutes: edge.connection.travelMinutes }));
  $('scene-exits').innerHTML = exits.map((exit) => {
    const destination = world.locations.find((entry) => entry.id === exit.toLocationId);
    return `<button class="btn btn-sm exit-btn" data-destination="${escapeHtml(exit.toLocationId)}">↗ ${escapeHtml(destination?.name ?? exit.toLocationId)} <span>${exit.travelMinutes}m</span></button>`;
  }).join('') || '<span class="muted">No exits nearby</span>';

  const named: SceneTokenInput[] = [...app.trackers.getAllCharacters()].map((tracker) => ({
    id: tracker.characterId,
    label: labelFor(tracker.characterId),
    role: tracker.characterId === 'player' ? 'player' : 'named_agent',
    locationId: tracker.locationId,
    inTransit: Boolean(tracker.inTransit)
  }));
  for (const npc of world.worldNpcs ?? []) {
    const id = String(npc['id'] ?? '');
    const npcLocationId = String(npc['originLocationId'] ?? '');
    if (id && npcLocationId) named.push({ id, label: labelFor(id), role: 'world_npc', locationId: npcLocationId });
  }
  const population = app.world.getPopulationAtHour(locationId, app.clock.format().hour);
  const crowd: SceneTokenInput[] = Array.from({ length: population }, (_, index) => ({
    id: `ambient:${locationId}:${index + 1}`,
    label: 'Unknown person',
    role: 'ambient',
    locationId
  }));
  const objectInputs: SceneTokenInput[] = location.objects.map((object, index) => ({
    id: `object:${object.id ?? index}`,
    label: object.name ?? 'Object',
    role: 'object',
    locationId,
    ...(object.position ? { preferredPosition: { x: 24 + object.position.x / (location.roomOutline?.width ?? 10) * 592, y: 20 + object.position.y / (location.roomOutline?.height ?? 8) * 200 } } : {})
  }));
  const tokens = computeDeterministicSceneLayout(locationId, 640, 240, visitSeed, [...named, ...crowd, ...objectInputs]);
  const latestSpeech = [...app.feed].reverse().find((item) => item.kind === 'dialogue' && item.speaker)?.speaker;
  const points = tokens.map((token) => {
    if (token.role === 'object') {
      const objectId = token.id.slice('object:'.length);
      const objectState = app.trackers.getLocation(locationId)?.objectStates[objectId] ?? 'available';
      return `<g class="scene-object" data-object="${escapeHtml(objectId)}" tabindex="0" role="button" aria-label="Inspect ${escapeHtml(token.label)}, ${escapeHtml(objectState)}"><rect x="${token.x - 29}" y="${token.y - 12}" width="58" height="24" rx="5" fill="#242c3b" stroke="#77839d"/><text x="${token.x}" y="${token.y + 3}" text-anchor="middle" fill="#d7deec" font-size="9">${escapeHtml(token.label.slice(0, 12))}</text></g>`;
    }
    const tracker = app.trackers.getCharacter(token.id);
    const color = token.id === 'player' ? '#8cb0ff' : token.role === 'ambient' ? '#b3a4d6' : token.role === 'world_npc' ? '#efbd77' : '#70d6b2';
    const statusColor = tracker?.status === 'wakeful' ? '#fbbf24' : tracker?.status === 'asleep' ? '#8b95ad' : '#38c172';
    const selected = token.id === selectedTarget;
    const radius = token.role === 'ambient' ? 10 : selected ? 17 : 14;
    const shortLabel = token.role === 'ambient' ? '•' : token.label.slice(0, 1).toUpperCase();
    const sprite = token.role === 'ambient' ? undefined : getSpriteSource(token.id);
    const activity = tracker?.status === 'wakeful' ? '!' : tracker?.status === 'asleep' ? '☾' : tracker?.status === 'busy' ? '◷' : tracker?.status === 'following' ? '↗' : '';
    const speaking = latestSpeech === token.id ? ' speaking' : '';
    const wakeful = tracker?.status === 'wakeful';
    const arriving = arrivingPlayer && token.id === 'player';
    return `<g class="scene-token ${token.role === 'ambient' ? 'background-figure' : ''}${speaking}${wakeful ? ' wakeful-alert' : ''}${arriving ? ' arrival-enter' : ''}" data-character="${escapeHtml(token.id)}" tabindex="0" role="button" aria-label="Inspect ${escapeHtml(token.label)}${tracker ? `, ${tracker.status}` : ''}${wakeful ? ', wakeful alert' : ''}${arriving ? ', just arrived' : ''}"><circle class="status-ring" cx="${token.x}" cy="${token.y}" r="${radius + 3}" fill="none" stroke="${token.role === 'ambient' ? '#5c526d' : statusColor}" stroke-width="2"/>${wakeful ? `<circle class="wakeful-ring" cx="${token.x}" cy="${token.y}" r="${radius + 7}" fill="none" stroke="#fbbf24" stroke-width="2" stroke-dasharray="3 2"/>` : ''}<circle cx="${token.x}" cy="${token.y}" r="${radius}" fill="#1c202c" stroke="${color}" stroke-width="2"/>${sprite ? `<image href="${escapeHtml(sprite)}" x="${token.x - radius + 1}" y="${token.y - radius + 1}" width="${radius * 2 - 2}" height="${radius * 2 - 2}" preserveAspectRatio="xMidYMid slice" clip-path="inset(0 round ${radius}px)"/>` : `<text x="${token.x}" y="${token.y + 4}" text-anchor="middle" fill="${color}" font-size="10" font-weight="700">${shortLabel}</text>`}${activity ? `<text class="activity-icon" x="${token.x + radius + 3}" y="${token.y - radius}" fill="${statusColor}" font-size="12">${activity}</text>` : ''}<text x="${token.x}" y="${token.y + 25}" text-anchor="middle" fill="#e6eaf2" font-size="10">${escapeHtml(token.role === 'ambient' ? 'Unknown' : token.label)}</text></g>`;
  }).join('');
  const recentSpeakers = [...app.feed].filter((item) => item.kind === 'dialogue' && item.speaker).slice(-2).map((item) => item.speaker!);
  const speakerIds = [...new Set(recentSpeakers)];
  const speakerA = tokens.find((token) => token.id === speakerIds[0]);
  const speakerB = tokens.find((token) => token.id === speakerIds[1]);
  const conversationLine = speakerA && speakerB ? `<line class="conversation-link" x1="${speakerA.x}" y1="${speakerA.y}" x2="${speakerB.x}" y2="${speakerB.y}" stroke="#6d8fd1" stroke-width="2" stroke-dasharray="4 4"/>` : '';
  const door = exits.map((exit, index) => {
    const destination = world.locations.find((entry) => entry.id === exit.toLocationId);
    const locked = Boolean(destination && app.world.isLocationLocked(destination.id, app.clock.format().hour * 60 + app.clock.format().minute) && !destination.lock.allowedKeyIds.some((key) => app.trackers.getCharacter('player')!.keys.includes(key)));
    const hasKey = Boolean(destination?.lock.allowedKeyIds.some((key) => app.trackers.getCharacter('player')!.keys.includes(key)));
    const side = index % 4;
    const offset = 0.28 + Math.floor(index / 4) * 0.2;
    let path: string; let labelX: number; let labelY: number; let anchor = 'middle';
    if (side === 0) { const x = 24 + offset * 592; path = `M${x - 13} 20h26`; labelX = x; labelY = 16; }
    else if (side === 1) { const x = 24 + offset * 592; path = `M${x - 13} 220h26`; labelX = x; labelY = 236; }
    else if (side === 2) { const y = 20 + offset * 200; path = `M24 ${y - 13}v26`; labelX = 31; labelY = y - 16; anchor = 'start'; }
    else { const y = 20 + offset * 200; path = `M616 ${y - 13}v26`; labelX = 609; labelY = y - 16; anchor = 'end'; }
    const lockMark = locked ? '🔒 ' : hasKey ? '🔑 ' : '';
    return `<g class="scene-door" data-door="${escapeHtml(exit.toLocationId)}" tabindex="0" role="button" aria-label="${locked ? 'Locked door' : hasKey ? 'Door, key held' : 'Door'} to ${escapeHtml(destination?.name ?? exit.toLocationId)}, ${exit.travelMinutes} minutes"><path d="${path}" stroke="#10131b" stroke-width="10"/><text x="${labelX}" y="${labelY}" text-anchor="${anchor}" fill="${locked ? '#f59e0b' : hasKey ? '#70d6b2' : '#8b95ad'}" font-size="9">${lockMark}${escapeHtml(destination?.name ?? exit.toLocationId)} · ${exit.travelMinutes}m</text></g>`;
  }).join('');
  $('scene-svg').innerHTML = `<rect x="24" y="20" width="592" height="200" rx="12" fill="#141923" stroke="#49536a" stroke-width="3"/>${door}${conversationLine}${points}`;
  if (arrivingPlayer) window.setTimeout(() => { arrivingPlayer = false; $('scene-svg').querySelector('.arrival-enter')?.classList.remove('arrival-enter'); }, 700);

  const present = [...named.filter((token) => token.locationId === locationId && !token.inTransit), ...crowd];
  $('present-roster').innerHTML = present.map((person) => {
    const status = app.trackers.getCharacter(person.id)?.status;
    const statusLabel = person.role === 'ambient' ? 'background figure' : `${status ?? 'present'} · here`;
    const icon = status === 'asleep' ? '☾' : status === 'wakeful' ? '!' : person.role === 'ambient' ? '◌' : '●';
    return `<button class="roster-item ${person.id === selectedTarget ? 'selected' : ''}" data-character="${escapeHtml(person.id)}"><span class="roster-name"><span class="avatar-dot" style="background:${person.role === 'player' ? '#8cb0ff' : person.role === 'ambient' ? '#b3a4d6' : '#70d6b2'}"></span>${escapeHtml(person.label)}</span><span class="sub-text">${icon} ${escapeHtml(statusLabel)}</span></button>`;
  }).join('');
  $('room-pop-badge').textContent = `Crowd ${population}`;

  // World roster: mirrors all map entities (named characters + ambient) across all locations
  const allCharacters = [...app.trackers.getAllCharacters()];
  const allAmbient = (world.worldNpcs ?? []).filter((npc) => npc['category'] === 'ambient');
  const allEntities = [
    ...allCharacters.map((c) => ({ id: c.characterId, label: labelFor(c.characterId), role: c.characterId === 'player' ? 'player' : 'named', locationId: c.locationId, inTransit: c.inTransit, status: c.status })),
    ...allAmbient.map((npc) => ({ id: `ambient:${npc['id']}`, label: String(npc['name'] ?? 'Unknown person'), role: 'ambient', locationId: String(npc['originLocationId']), inTransit: false, status: 'present' }))
  ];
  $('world-roster').innerHTML = allEntities.map((entity) => {
    const loc = world.locations.find((l) => l.id === entity.locationId);
    const locName = entity.inTransit ? 'in transit' : loc?.name ?? entity.locationId;
    const icon = entity.status === 'asleep' ? '☾' : entity.status === 'wakeful' ? '!' : entity.inTransit ? '↗' : entity.role === 'ambient' ? '◌' : '●';
    return `<button class="roster-item" data-character="${escapeHtml(entity.id)}" data-location="${escapeHtml(entity.locationId)}"><span class="roster-name"><span class="avatar-dot" style="background:${entity.role === 'player' ? '#8cb0ff' : entity.role === 'ambient' ? '#b3a4d6' : '#70d6b2'}"></span>${escapeHtml(entity.label)}</span><span class="sub-text">${icon} ${escapeHtml(locName)}${entity.inTransit ? ' · in transit' : ''}</span></button>`;
  }).join('') || '<span class="muted">No characters in the world yet.</span>';

  $('world-locations').innerHTML = world.locations.map((entry) => `<button class="loc-item ${entry.id === locationId ? 'current' : ''}" data-location="${escapeHtml(entry.id)}"><span>${escapeHtml(entry.name)}</span><span class="sub-text">${escapeHtml(entry.access)}</span></button>`).join('');
  renderInspector();
}

function renderInspector(): void {
  if (inspectorShowingObject) return;
  const player = app.trackers.getCharacter('player')!;
  const inventory = player.inventory.map((item) => `<span class="chip">${escapeHtml(item.itemId)} ×${item.quantity}</span>`).join('') || '<span class="muted">Empty</span>';
  $('player-outfit').textContent = player.outfit;
  $('player-status').textContent = player.status;
  $('player-inventory').innerHTML = inventory;
  $('player-keys').innerHTML = player.keys.map((key) => `<span class="chip">${escapeHtml(key)}</span>`).join('') || '<span class="muted">None</span>';

  const localCharacters = [...app.trackers.getAllCharacters()].filter((item) => item.locationId === app.getPlayerLocationId() && item.characterId !== 'player');
  const localNpcs = (world.worldNpcs ?? []).filter((npc) => String(npc['originLocationId']) === app.getPlayerLocationId());
  const npcOptions = localNpcs.map((npc) => `<option value="${escapeHtml(String(npc['id']))}">${escapeHtml(String(npc['name'] ?? 'World NPC'))}</option>`).join('');
  const ambientTarget = selectedTarget.startsWith('ambient:') ? `<option value="${escapeHtml(selectedTarget)}">Unknown person</option>` : '';
  $('target-select').innerHTML = '<option value="">Everyone here</option>' + localCharacters.map((item) => `<option value="${escapeHtml(item.characterId)}">${escapeHtml(labelFor(item.characterId))}</option>`).join('') + npcOptions + ambientTarget;
  ($('target-select') as HTMLSelectElement).value = selectedTarget;
  const inspector = $('inspector-content');
  if (!selectedTarget) {
    inspector.innerHTML = '<p class="muted">Select someone in the room to set your Say target.</p>';
    return;
  }
  const tracker = app.trackers.getCharacter(selectedTarget);
  const worldNpc = getWorldNpc(selectedTarget);
  if (!tracker && !worldNpc && !selectedTarget.startsWith('ambient:')) return;
  if (selectedTarget.startsWith('ambient:')) {
    inspector.innerHTML = `<div class="character-card"><div class="character-avatar ambient-avatar">?</div><div><strong>Unknown person</strong><p class="muted">Background figure · nearby</p></div></div><p class="muted">You can speak with them. Their identity and inventory stay unknown.</p>${observer ? '' : '<button id="inspect-talk" class="btn btn-primary btn-sm">Talk to this person</button><button id="inspect-follow" class="btn btn-sm">Ask to follow</button>'}`;
  } else if (worldNpc) inspector.innerHTML = `<div class="character-card"><div class="character-avatar npc-avatar">${escapeHtml(labelFor(selectedTarget).slice(0, 1).toUpperCase())}</div><div><strong>${escapeHtml(labelFor(selectedTarget))}</strong><p class="muted">World NPC · present here</p></div></div><p class="muted">${escapeHtml(String(worldNpc['briefProfile'] ?? 'A familiar person in this location.'))}</p>${observer ? '' : '<button id="inspect-talk" class="btn btn-primary btn-sm">Talk</button><button id="inspect-appointment" class="btn btn-sm">Make appointment</button>'}`;
  else inspector.innerHTML = `<div class="character-card"><div class="character-avatar">${escapeHtml(labelFor(selectedTarget).slice(0, 1).toUpperCase())}</div><div><strong>${escapeHtml(labelFor(selectedTarget))}</strong><p class="muted">${escapeHtml(tracker!.status)} · ${escapeHtml(tracker!.outfit)}</p></div></div><p class="muted">You can talk with someone present in the scene.</p>${observer ? '' : '<button id="inspect-talk" class="btn btn-primary btn-sm">Say hello</button><button id="inspect-appointment" class="btn btn-sm">Make appointment</button><button id="inspect-follow-named" class="btn btn-sm">Ask to follow</button>'}`;
  document.getElementById('inspect-talk')?.addEventListener('click', () => {
    mode = 'say'; updateMode(); ($('chat-input') as HTMLInputElement).value = `Hello, ${labelFor(selectedTarget)}.`; $('chat-input').focus();
  });
  document.getElementById('inspect-appointment')?.addEventListener('click', () => showAppointmentForm(selectedTarget));
  document.getElementById('inspect-follow-named')?.addEventListener('click', () => { if (app.proposeFollow(selectedTarget)) { render(); if (!$('diagnostics-panel').classList.contains('hidden')) renderDiagnostics(); } });
  document.getElementById('inspect-follow')?.addEventListener('click', () => {
    app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: 'The unknown person keeps their distance; they cannot enter the named-character follow system.', timeLabel: app.clock.format().time }); render();
  });
}

function showAppointmentForm(participantId: string): void {
  $('inspector-title').textContent = 'Make an appointment';
  const nextHour = Math.floor((app.clock.format().hour * 60 + app.clock.format().minute + 60) % 1440);
  const defaultTime = `${String(Math.floor(nextHour / 60)).padStart(2, '0')}:${String(nextHour % 60).padStart(2, '0')}`;
  const locationId = app.getPlayerLocationId();
  $('inspector-content').innerHTML = `<p class="muted">Schedule a shared appointment with ${escapeHtml(labelFor(participantId))}. ${window.rpgDesktop ? 'Saved on this device.' : 'Stored for this browser session only.'}</p><label class="field"><span>Date</span><input id="appointment-date" type="date" value="${escapeHtml(app.clock.format().date)}" /></label><label class="field"><span>Time</span><input id="appointment-time" type="time" value="${defaultTime}" /></label><label class="field"><span>Place</span><select id="appointment-location">${world.locations.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === locationId ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></label><label class="field"><span>Note</span><input id="appointment-note" type="text" value="Meet up" maxlength="240" required /></label><button id="appointment-save" class="btn btn-primary btn-sm">Save appointment</button>`;
  $('appointment-save').addEventListener('click', () => {
    try {
      app.makeAppointment(participantId, ($('appointment-date') as HTMLInputElement).value, ($('appointment-time') as HTMLInputElement).value, ($('appointment-location') as HTMLSelectElement).value, ($('appointment-note') as HTMLInputElement).value);
      const savedAppointment = app.appointments.at(-1);
      if (savedAppointment && window.rpgDesktop) void window.rpgDesktop.saveAppointment(savedAppointment).then(() => { $('debug-status').textContent = 'Appointment saved on this device.'; }).catch((error) => {
        const message = `Appointment was created for this session but could not be saved: ${error instanceof Error ? error.message : 'desktop storage error'}`;
        app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: message, timeLabel: app.clock.format().time });
        $('debug-status').textContent = message;
      });
      render();
    } catch (error) {
      app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: error instanceof Error ? error.message : 'Appointment details are invalid.', timeLabel: app.clock.format().time });
      renderFeed();
    }
  });
}

function render(): void {
  const locationId = app.getPlayerLocationId();
  const location = world.locations.find((entry) => entry.id === locationId)!;
  $('world-name').textContent = world.name.replace(' (First Playable Milestone)', '');
  $('clock-weekday').textContent = timeText().split(' · ')[0]!;
  $('clock-date').textContent = app.clock.format().date;
  $('clock-time').textContent = app.clock.format().time;
  const badge = $('clock-state-badge');
  badge.textContent = app.clock.isPaused() ? 'PAUSED' : `LIVE ${app.clock.getSpeed()}x`;
  badge.className = `badge ${app.clock.isPaused() ? 'badge-paused' : 'badge-ok'}`;
  document.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((button) => button.classList.toggle('active', Number(button.dataset.speed) === app.clock.getSpeed()));
  $('llm-status-badge').textContent = app.settings.noLlmMode ? '● Offline mode' : '● Local endpoint';
  $('llm-status-badge').className = `badge ${app.settings.noLlmMode ? 'badge-nollm' : 'badge-llm'}`;
  $('scene-desc').setAttribute('data-location', location.name);
  $('app').classList.toggle('observer-active', observer);
  $('observer-warning').classList.toggle('hidden', !observer);
  $('observer-panel').classList.toggle('hidden', !observer);
  $('inspector-mode-badge').textContent = observer ? 'Observer · read only' : 'Player View';
  $('inspector-title').textContent = observer ? 'Observer Inspector' : 'Inspector';
  $('observer-warning').textContent = observer ? `OBSERVER MODE — Read-only · ${world.locations.find((entry) => entry.id === (observerLocationId || app.getPlayerLocationId()))?.name}` : 'OBSERVER MODE — Read-only';
  document.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('#input-form input, #input-form button, .quick-btn, #btn-mode-toggle, #target-select').forEach((control) => { control.disabled = observer; });
  applyLayoutPreferences();
  renderRoom(); renderFeed();
  renderObserverGraph();
}

function renderObserverGraph(): void {
  const nodes = world.locations.map((location, index) => {
    const grid = location.gridPosition ?? { x: index, y: 0 };
    return { location, x: 42 + grid.x * 65, y: 35 + grid.y * 55 };
  });
  const coords = new Map(nodes.map((node) => [node.location.id, node]));
  const edges = world.connections.map((connection) => {
    const from = coords.get(connection.fromLocationId); const to = coords.get(connection.toLocationId);
    if (!from || !to) return '';
    return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#56617a" stroke-width="2"/><text x="${(from.x + to.x) / 2}" y="${(from.y + to.y) / 2 - 4}" fill="#929bb0" font-size="8">${connection.travelMinutes}m</text>`;
  }).join('');
  $('observer-world-map').innerHTML = `${edges}${nodes.map(({ location, x, y }) => {
    const active = observerLocationId === location.id || (!observerLocationId && app.getPlayerLocationId() === location.id);
    const pop = app.world.getPopulationAtHour(location.id, app.clock.format().hour);
    const occupants = [...app.trackers.getAllCharacters()].filter((tracker) => tracker.locationId === location.id && !tracker.inTransit).slice(0, 4);
    const characterDots = occupants.map((tracker, index) => `<circle cx="${x - 7 + index * 5}" cy="${y + 4}" r="2" fill="${tracker.characterId === 'player' ? '#8cb0ff' : '#70d6b2'}"/>`).join('');
    const lockMark = location.lock.isLocked ? ' · 🔒' : '';
    const localTime = formatSimTime('2026-12-20', app.getLocalSimMinutes(location.id)).time;
    return `<g class="observer-node" data-observe-location="${escapeHtml(location.id)}" tabindex="0" role="button" aria-label="Inspect ${escapeHtml(location.name)}, local time ${localTime}, population ${pop}${location.lock.isLocked ? ', locked' : ''}, ${occupants.length} named characters"><circle cx="${x}" cy="${y}" r="${8 + Math.min(5, pop)}" fill="${location.access === 'private' ? '#272c3a' : '#243244'}" stroke="${active ? '#f0b65b' : location.lock.isLocked ? '#ef8c69' : '#6d85ae'}" stroke-width="2"/>${characterDots}<text x="${x}" y="${y + 22}" text-anchor="middle" fill="#dce2ee" font-size="8">${escapeHtml(location.name.slice(0, 15))}${lockMark}</text><text x="${x}" y="${y + 31}" text-anchor="middle" fill="#929bb0" font-size="7">${localTime} · Pop ${pop}</text></g>`;
  }).join('')}`;
  if (observerLocationId) {
    const location = world.locations.find((item) => item.id === observerLocationId);
    $('observer-world-label').textContent = location ? `Observer view · ${location.name} · player remains in ${world.locations.find((item) => item.id === app.getPlayerLocationId())?.name}` : 'World graph';
  } else $('observer-world-label').textContent = 'World graph · select a location to inspect';
  const focusedId = selectedTarget && app.trackers.getCharacter(selectedTarget)
    ? selectedTarget
    : app.trackers.getAllCharacters().find((tracker) => tracker.characterId !== 'player' && tracker.locationId === (observerLocationId || app.getPlayerLocationId()))?.characterId ?? 'player';
  const snapshot = inspectCharacterInObserverMode(focusedId, app.trackers, app.events);
  const privateEvents = snapshot?.events.filter((entry) => entry.participants.includes(focusedId)) ?? [];
  const timeline = privateEvents.slice(-8).map((entry) => `${formatSimTime('2026-12-20', entry.simMinutes).time} · ${entry.summary}`).join('\n');
  const debug = $('observer-debug');
  debug.setAttribute('role', 'tabpanel');
  debug.setAttribute('tabindex', '0');
  if (!snapshot) debug.textContent = 'No observer snapshot available.';
  else if (observerInspectorTab === 'tracker') debug.textContent = `${labelFor(focusedId)} · read-only tracker snapshot\n${JSON.stringify(snapshot.tracker, null, 2)}`;
  else if (observerInspectorTab === 'activity') debug.textContent = `${labelFor(focusedId)} · read-only activity timeline (${privateEvents.length} events)${timeline ? `\n${timeline}` : '\nNo recorded activity yet.'}${showThinks ? '\n\nPrivate thought records are not available in this fixture.' : ''}`;
  else if (observerInspectorTab === 'schedule') {
    const character = world.characters.find((entry) => String(entry['id']) === focusedId) as CharacterDef | undefined;
    const npc = getWorldNpc(focusedId);
    const hint = character?.['scheduleHints'] ?? npc?.['scheduleHints'];
    const schedule = dailySchedules.get(focusedId);
    const entries = schedule?.items.map((item) => `${item.time} · ${item.location} · ${item.activity.tool}${item.note ? ` (${item.note})` : ''}`).join('\n');
    const weekly = (world as WorldPackage & { weeklySchedules?: Record<string, string[]> }).weeklySchedules?.[focusedId];
    debug.textContent = `Schedule · ${labelFor(focusedId)}\n${schedule ? `Daily plan · ${schedule.day}\n${entries || 'No scheduled activities.'}` : hint ? `Card schedule hint (not an active schedule):\n${String(hint)}` : 'No daily schedule data is available.'}\n\nWeekly plan\n${weekly?.length ? weekly.join('\n') : 'No weekly schedule data is available.'}`;
  }
  else if (observerInspectorTab === 'memory') {
    const banks = (world as WorldPackage & { memoryBanks?: Record<string, { daily?: string; weekly?: string; monthly?: string }> }).memoryBanks?.[focusedId];
    debug.textContent = `Memory banks · ${labelFor(focusedId)}\nDaily\n${banks?.daily ?? 'No daily memory is available.'}\n\nWeekly\n${banks?.weekly ?? 'No weekly memory is available.'}\n\nMonthly\n${banks?.monthly ?? 'No monthly memory is available.'}${showThinks ? '\n\nPrivate thought records are not available in this fixture.' : ''}`;
  }
  else {
    const appointments = app.appointments.filter((entry) => entry.participantIds.includes(focusedId));
    debug.textContent = appointments.length
      ? `Appointments · ${labelFor(focusedId)}\n${appointments.map((entry) => `${entry.date} · ${entry.time} · ${world.locations.find((item) => item.id === entry.locationId)?.name ?? entry.locationId} · ${entry.note} · ${entry.status}`).join('\n')}`
      : `Appointments · ${labelFor(focusedId)}\nNo appointments have been recorded for this character.`;
  }
  document.querySelectorAll<HTMLButtonElement>('[data-observer-tab]').forEach((button) => {
    const active = button.dataset.observerTab === observerInspectorTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });
}

function renderDiagnostics(): void {
  const rejections = app.pipeline.getRejections();
  const events = app.events.getAll();
  const logs = readPromptLogs();
  const simMinutesSinceStart = Math.max(0, app.clock.getSimMinutes() - 480);
  const tokenEstimate = estimateTokensPerSimDay(logs.map((entry) => ({
    simMinutesElapsed: logs.length ? simMinutesSinceStart / logs.length : 0,
    totalTokens: Math.ceil((entry.prompt.length + entry.response.length) / 4)
  })));
  $('diagnostics-summary').innerHTML = `<div class="kv-row"><span>Clock</span><strong>${app.clock.format().time} · ${app.clock.isPaused() ? 'paused' : `${app.clock.getSpeed()}x`}</strong></div><div class="kv-row"><span>Committed events</span><strong>${events.length}</strong></div><div class="kv-row"><span>Rejected transactions</span><strong>${rejections.length}</strong></div><div class="kv-row"><span>Queued / active calls</span><strong>${promptScheduler.getQueueLength()} / ${promptScheduler.getActiveCount()}</strong></div><div class="kv-row"><span>Prompt logs</span><strong>${readPromptLogs().length} · ${promptRetentionDays} day retention</strong></div><div class="kv-row"><span>Tokens / sim day</span><strong>${tokenEstimate} · no usage samples</strong></div>`;
  const queuedCalls = promptScheduler.getQueuedCalls();
  $('diagnostics-call-queue').textContent = queuedCalls.length ? `Queued calls\n${queuedCalls.map((call) => `${call.priority} · ${call.endpointId} · ${Math.max(0, Date.now() - call.enqueuedAtMs)} ms`).join('\n')}` : `No queued calls · ${promptScheduler.getActiveCount()} active`;
  const lagRows = world.locations.map((location) => app.localClocks.getState(location.id, app.getPlayerLocationId()));
  $('diagnostics-summary').insertAdjacentHTML('beforeend', `<div class="kv-row"><span>Scene lag</span><strong>${lagRows.map((row) => `${escapeHtml(row.locationId)} ${row.lagMinutes}m ${row.lagStatus}`).join(' · ')}</strong></div>`);
  const recentLogs = logs.slice().reverse();
  $('prompt-inspector-entries').innerHTML = recentLogs.length ? recentLogs.map((entry) => `<details><summary>${new Date(entry.at).toLocaleString()} · ${escapeHtml(entry.character)} · ${escapeHtml(entry.status)}</summary><div><strong>Prompt</strong><pre>${escapeHtml(entry.prompt)}</pre><strong>Response</strong><pre>${escapeHtml(entry.response)}</pre></div></details>`).join('') : 'No prompt calls have been made in this browser session.';
  ($('prompt-retention-days') as HTMLSelectElement).value = String(promptRetentionDays);
  const sceneLocationId = observerLocationId || app.getPlayerLocationId();
  const sceneEvents = events.filter((entry) => entry.locationId === sceneLocationId);
  $('diagnostics-events').textContent = `${world.locations.find((location) => location.id === sceneLocationId)?.name ?? sceneLocationId} · scene event timeline\n` + (sceneEvents.slice(-12).reverse().map((entry) => {
    const causeId = entry.payload['causeEventId'];
    const consequences = sceneEvents.filter((candidate) => candidate.payload['causeEventId'] === String(entry.seq) || candidate.payload['causeEventId'] === entry.txId);
    return `${String(entry.seq).padStart(4, '0')} · ${formatSimTime('2026-12-20', entry.simMinutes).time} · tx ${entry.txId} · ${entry.summary}${causeId ? `\n  caused by event ${String(causeId)}` : ''}${consequences.length ? `\n  led to ${consequences.map((item) => `event ${item.seq}`).join(', ')}` : ''}`;
  }).join('\n') || 'No committed engine events in this scene yet.');

  // Causal event timeline: group events by cause/consequence chains
  const causalContainer = $('diagnostics-causal');
  if (causalContainer) {
    const eventMap = new Map(sceneEvents.map((e) => [String(e.seq), e]));
    const roots = sceneEvents.filter((e) => !e.payload['causeEventId']);
    const visited = new Set<string>();
    let causalHtml = '';
    function renderChain(entry: typeof sceneEvents[number], depth: number): void {
      const indent = '  '.repeat(depth);
      const causeId = entry.payload['causeEventId'];
      const children = sceneEvents.filter((c) => c.payload['causeEventId'] === String(entry.seq) || c.payload['causeEventId'] === entry.txId);
      causalHtml += `${indent}${String(entry.seq).padStart(4, '0')} · ${formatSimTime('2026-12-20', entry.simMinutes).time} · ${entry.type} · ${entry.summary}`;
      if (causeId) causalHtml += ` ← caused by #${causeId}`;
      causalHtml += '\n';
      visited.add(String(entry.seq));
      for (const child of children) {
        if (!visited.has(String(child.seq))) renderChain(child, depth + 1);
      }
    }
    if (roots.length === 0 && sceneEvents.length > 0) {
      // All events have causes; pick the oldest as root
      const oldest = sceneEvents.reduce((a, b) => a.simMinutes < b.simMinutes ? a : b);
      renderChain(oldest, 0);
    } else {
      for (const root of roots) {
        if (!visited.has(String(root.seq))) renderChain(root, 0);
      }
    }
    // Show any unvisited events as isolated
    const unvisited = sceneEvents.filter((e) => !visited.has(String(e.seq)));
    if (unvisited.length > 0) {
      causalHtml += `\n${indent}${unvisited.length} isolated event(s) not shown above\n`;
      for (const e of unvisited) {
        causalHtml += `  ${String(e.seq).padStart(4, '0')} · ${formatSimTime('2026-12-20', e.simMinutes).time} · ${e.type} · ${e.summary}\n`;
      }
    }
    causalContainer.textContent = causalHtml || 'No causal chains to display.';
  }
  const decisions = app.getFollowDecisionIds();
  const debugCharacters = [...app.trackers.getAllCharacters()].filter((tracker) => tracker.characterId !== 'player');
  const debugSelect = $('debug-character-select') as HTMLSelectElement;
  const selectedDebugId = debugSelect.value;
  debugSelect.innerHTML = debugCharacters.map((tracker) => `<option value="${escapeHtml(tracker.characterId)}">${escapeHtml(labelFor(tracker.characterId))}</option>`).join('') || '<option value="">No named characters</option>';
  if (debugCharacters.some((tracker) => tracker.characterId === selectedDebugId)) debugSelect.value = selectedDebugId;
  const debugCharacterId = debugSelect.value;
  const freezeButton = $('debug-freeze-schedule') as HTMLButtonElement;
  freezeButton.disabled = !debugCharacterId || !dailySchedules.has(debugCharacterId);
  freezeButton.textContent = debugCharacterId && app.isScheduleFrozen(debugCharacterId) ? 'Resume schedule' : 'Freeze schedule';
  const decisionCards = app.interaction.getPendingDecisions();
  $('debug-decisions').innerHTML = [
    ...decisions.map((id) => `<div class="decision-row"><span>${escapeHtml(labelFor(id))} is deciding to follow.</span><button class="btn btn-xs" data-follow-response="follow" data-follow-id="${escapeHtml(id)}">Accept</button><button class="btn btn-xs" data-follow-response="decline" data-follow-id="${escapeHtml(id)}">Decline</button></div>`),
    ...decisionCards.map((card) => `<div class="decision-row"><span>${escapeHtml(labelFor(card.characterId))}: ${escapeHtml(card.summary)}</span>${card.options.map((option) => `<button class="btn btn-xs" data-decision-response="${escapeHtml(option)}" data-decision-id="${escapeHtml(card.id)}">${escapeHtml(option)}</button>`).join('')}</div>`)
  ].join('') || '<span class="muted">No pending decisions.</span>';
  $('debug-decisions').querySelectorAll<HTMLButtonElement>('[data-decision-response]').forEach((button) => button.addEventListener('click', () => {
    app.interaction.resolveDecision(button.dataset.decisionId!, button.dataset.decisionResponse!);
    render(); renderDiagnostics();
  }));
  $('debug-decisions').querySelectorAll<HTMLButtonElement>('[data-follow-response]').forEach((button) => button.addEventListener('click', () => {
    app.respondToFollowDecision(button.dataset.followId!, button.dataset.followResponse as 'follow' | 'decline'); render(); renderDiagnostics();
  }));
  $('diagnostics-world').textContent = JSON.stringify({ clock: app.clock.getState(), trackers: [...app.trackers.getAllCharacters()], locations: world.locations.map((location) => ({ id: location.id, name: location.name, population: app.world.getPopulationAtHour(location.id, app.clock.format().hour), locked: app.world.isLocationLocked(location.id, app.clock.format().hour * 60 + app.clock.format().minute) })), rejections }, null, 2);
  renderSaveSelect();
}

function renderSaveSelect(): void {
  const select = $('save-load-select') as HTMLSelectElement;
  const saves = app.listSaves();
  select.innerHTML = saves.length ? saves.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('') : '<option value="">No saves</option>';
}

function requestLiveReply(userInput: string, characterId: string): void {
  if (!app.settings.endpointUrl.trim() || !app.settings.model.trim()) {
    app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: 'Set an endpoint URL and model in Settings before requesting a live reply.', timeLabel: app.clock.format().time });
    renderFeed();
    return;
  }
  const character = world.characters.find((entry) => String(entry['id']) === characterId) as CharacterDef | undefined;
  const npc = getWorldNpc(characterId);
  const tracker = app.trackers.getCharacter(characterId);
  const location = world.locations.find((entry) => entry.id === app.getPlayerLocationId());
  const card = character ?? npc;
  const prompt = buildCacheOrderedPrompt({
    characterCard: JSON.stringify(card ?? { id: characterId, name: labelFor(characterId) }),
    memoryBanks: {},
    todayVerbatimLog: app.feed.filter((item) => item.kind === 'dialogue' && (item.speaker === characterId || item.speaker === 'player')).slice(-20).map((item) => `${item.speaker === 'player' ? 'You' : labelFor(item.speaker!)}: ${item.text}`).join('\n'),
    volatileContext: { timeLabel: app.clock.format().time, locationLabel: location?.name ?? app.getPlayerLocationId(), trackerJson: JSON.stringify(tracker ?? {}), currentEvent: `The player says: ${userInput}` }
  });
  const generationId = `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (activeGenerationId) promptScheduler.cancelGeneration(activeGenerationId);
  activeGenerationId = generationId;
  app.interaction.beginTurn(characterId, generationId, 'abort');
  const endpointId = app.settings.endpointUrl;
  const callId = generationId;
  promptScheduler.setEndpointLimit(endpointId, 1);
  promptScheduler.enqueue({ id: callId, generationId, endpointId, priority: 'user', enqueuedAtMs: Date.now() });
  pendingCallIds.add(callId);
  const profile = parseEndpointProfile({
    id: endpointId, name: 'Browser endpoint', baseUrl: endpointId, model: app.settings.model, maxConcurrentRequests: 1, timeoutMs: 30_000, maxRetries: 0,
    capabilities: { toolCalling: 'untested', parallelToolCalls: 'unsupported', streaming: 'unsupported', structuredOutput: 'untested', cancellation: 'supported', usageReporting: 'untested', multimodal: 'unsupported' },
    fallbackProtocol: 'none'
  });
  const adapter = new OpenAiCompatibleAdapter(profile, {
    log: (entry) => savePromptLog({
      id: entry.generationId,
      at: entry.atMs,
      endpoint: entry.endpointId,
      model: entry.model,
      character: labelFor(characterId),
      prompt: entry.prompt,
      response: entry.response,
      status: entry.status + (entry.error ? ` · ${entry.error}` : '')
    })
  });
  adapter.setActiveGenerationId(generationId);
  promptJobs.set(callId, async () => {
    const sceneId = app.getPlayerLocationId();
    const nextActiveCount = (activeCallsByScene.get(sceneId) ?? 0) + 1;
    activeCallsByScene.set(sceneId, nextActiveCount);
    app.setActiveSceneCalls(sceneId, nextActiveCount);
    try {
      const result = await adapter.complete({ generationId, characterName: labelFor(characterId), locationName: location?.name ?? app.getPlayerLocationId(), timeLabel: app.clock.format().time, prompt: prompt.fullText, userInput, ...(sessionApiKey ? { apiKey: sessionApiKey } : {}) });
      if (app.interaction.isCancelled(generationId)) return;
      if (result.generationId === activeGenerationId && result.status !== 'stale') {
        app.interaction.completeTurn(characterId, generationId);
        app.speak(characterId, result.text, app.playerId);
        if (result.status === 'fallback') {
          app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: 'Endpoint unavailable — used the offline fallback reply.', timeLabel: app.clock.format().time });
        }
        render();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      savePromptLog({ id: generationId, at: Date.now(), endpoint: endpointId, model: app.settings.model, character: labelFor(characterId), prompt: prompt.fullText, response: message, status: 'error' });
      app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: `LLM request could not start: ${message}`, timeLabel: app.clock.format().time });
      renderFeed();
    } finally {

      const remainingCalls = Math.max(0, (activeCallsByScene.get(sceneId) ?? 1) - 1);
      if (remainingCalls) activeCallsByScene.set(sceneId, remainingCalls); else activeCallsByScene.delete(sceneId);
      app.setActiveSceneCalls(sceneId, remainingCalls);
      promptScheduler.complete(endpointId);
      pendingCallIds.delete(callId);
      promptJobs.delete(callId);
      pumpPromptQueue();
    }
  });
  pumpPromptQueue();
}

function pumpPromptQueue(): void {
  let scheduled = promptScheduler.dequeueNext();
  while (scheduled) {
    const job = promptJobs.get(scheduled.id);
    if (job) void job();
    else promptScheduler.complete(scheduled.endpointId);
    scheduled = promptScheduler.dequeueNext();
  }
  if (!$('diagnostics-panel').classList.contains('hidden')) renderDiagnostics();
}

function updateMode(): void {
  const button = $('btn-mode-toggle');
  button.textContent = mode.toUpperCase();
  button.classList.toggle('do-mode', mode === 'do');
  ($('chat-input') as HTMLInputElement).placeholder = mode === 'say' ? 'Say something (costs 0 sim time)…' : 'Describe what you want to do…';
}

// ── World Builder Functions (T5-02) ──────────────────────────────────────────

function openWorldBuilder(): void {
  worldBuilderOpen = true;
  $('world-builder-modal').classList.remove('hidden');
  renderWorldBuilderMap();
  renderWorldBuilderLocationList();
  renderWorldBuilderConnectionList();
  renderWorldBuilderLorebookList();
  renderWorldBuilderTemplates();
  renderWorldBuilderDoorList();
  updateWorldBuilderRevision();
}

function closeWorldBuilder(): void {
  worldBuilderOpen = false;
  $('world-builder-modal').classList.add('hidden');
  editingLocation = null;
  editingConnection = null;
  editingLorebook = null;
  selectedWorldLocationId = '';
  selectedWorldConnectionId = '';
  selectedWorldLorebookId = '';
}

function updateWorldBuilderRevision(): void {
  $('wb-map-revision')!.textContent = `Revision: ${worldBuilderRevision}`;
}

function incrementWorldRevision(): void {
  worldBuilderRevision += 1;
  world.revision = worldBuilderRevision;
  updateWorldBuilderRevision();
}

function renderWorldBuilderMap(): void {
  const nodes = world.locations.map((location, index) => {
    const grid = location.gridPosition ?? { x: index, y: 0 };
    const stored = nodePositions.get(location.id);
    return { location, x: stored?.x ?? (42 + grid.x * 80), y: stored?.y ?? (35 + grid.y * 65) };
  });
  const coords = new Map(nodes.map((node) => [node.location.id, node]));
  const edges = world.connections.map((connection) => {
    const from = coords.get(connection.fromLocationId);
    const to = coords.get(connection.toLocationId);
    if (!from || !to) return '';
    return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#56617a" stroke-width="2" stroke-dasharray="${connection.bidirectional ? 'none' : '6 3'}"/>`;
  }).join('');
  $('world-builder-map')!.innerHTML = `${edges}${nodes.map(({ location, x, y }) => {
    const selected = selectedWorldLocationId === location.id;
    const pop = app.world.getPopulationAtHour(location.id, app.clock.format().hour);
    const lockMark = location.lock.isLocked ? ' 🔒' : '';
    return `<g class="wb-map-node${selected ? ' selected' : ''}" data-wb-location="${escapeHtml(location.id)}" tabindex="0" role="button" aria-label="Select ${escapeHtml(location.name)}">${selected ? `<circle cx="${x}" cy="${y}" r="22" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 2"/>` : ''}<circle cx="${x}" cy="${y}" r="18" fill="${location.access === 'private' ? '#272c3a' : '#243244'}" stroke="${selected ? 'var(--accent)' : '#6d85ae'}" stroke-width="2"/><text x="${x}" y="${y + 3}" text-anchor="middle" fill="#dce2ee" font-size="9">${escapeHtml(location.name.slice(0, 4))}</text><text x="${x}" y="${y + 30}" text-anchor="middle" fill="#929bb0" font-size="7">${escapeHtml(location.name.slice(0, 12))}${lockMark}</text></g>`;
  }).join('')}`;
  // Drag support
  let dragging = false;
  let dragNode: HTMLElement | null = null;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  const mapEl = $('world-builder-map')!;
  const getSvgPoint = (clientX: number, clientY: number) => {
    const pt = mapEl.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(mapEl.getScreenCTM()!).x;
  };
  const getSvgPointY = (clientX: number, clientY: number) => {
    const pt = mapEl.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(mapEl.getScreenCTM()!).y;
  };
  mapEl.addEventListener('mousedown', (event) => {
    const node = (event.target as HTMLElement).closest<HTMLElement>('[data-wb-location]');
    if (!node || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = true;
    dragNode = node;
    const locId = node.dataset.wbLocation!;
    const svgX = getSvgPoint(event.clientX, event.clientY);
    const svgY = getSvgPointY(event.clientX, event.clientY);
    const stored = nodePositions.get(locId);
    const grid = world.locations.find((l) => l.id === locId)?.gridPosition ?? { x: 0, y: 0 };
    const baseX = 42 + grid.x * 80;
    const baseY = 35 + grid.y * 65;
    const nodeX = stored?.x ?? baseX;
    const nodeY = stored?.y ?? baseY;
    dragOffsetX = svgX - nodeX;
    dragOffsetY = svgY - nodeY;
    node.style.cursor = 'grabbing';
  });
  document.addEventListener('mousemove', (event) => {
    if (!dragging || !dragNode) return;
    event.preventDefault();
    const svgX = getSvgPoint(event.clientX, event.clientY) - dragOffsetX;
    const svgY = getSvgPointY(event.clientX, event.clientY) - dragOffsetY;
    const locId = dragNode.dataset.wbLocation!;
    nodePositions.set(locId, { x: svgX, y: svgY });
    renderWorldBuilderMap();
    if (selectedWorldLocationId === locId) renderWorldBuilderLocationEditor();
  });
  document.addEventListener('mouseup', () => {
    if (dragging && dragNode) { dragNode.style.cursor = ''; }
    dragging = false;
    dragNode = null;
  });
  // Click to select (only if not dragged)
  let mouseDownPos = { x: 0, y: 0 };
  mapEl.addEventListener('mousedown', (event) => { mouseDownPos = { x: event.clientX, y: event.clientY }; });
  mapEl.addEventListener('click', (event) => {
    if (Math.abs(event.clientX - mouseDownPos.x) > 3 || Math.abs(event.clientY - mouseDownPos.y) > 3) return;
    const node = (event.target as HTMLElement).closest<HTMLElement>('[data-wb-location]');
    if (!node) return;
    selectedWorldLocationId = node.dataset.wbLocation!;
    renderWorldBuilderMap();
    renderWorldBuilderLocationEditor();
  });
}

function renderWorldBuilderLocationList(): void {
  $('wb-location-list')!.innerHTML = world.locations.map((loc) =>
    `<button class="wb-lorebook-item${selectedWorldLocationId === loc.id ? ' selected' : ''}" data-wb-loc="${escapeHtml(loc.id)}"><strong>${escapeHtml(loc.name)}</strong><span class="wb-lorebook-meta"> · ${escapeHtml(loc.access)} · Pop ${loc.populationSchedule[8] ?? 0}</span></button>`
  ).join('') || '<p class="muted">No locations yet.</p>';
  $('wb-location-list')!.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-wb-loc]');
    if (!btn) return;
    selectedWorldLocationId = btn.dataset.wbLoc!;
    renderWorldBuilderLocationList();
    renderWorldBuilderMap();
    renderWorldBuilderLocationEditor();
  });
}

function renderWorldBuilderLocationEditor(): void {
  const editor = $('wb-location-editor')!;
  if (!selectedWorldLocationId) { editor.classList.add('hidden'); return; }
  editor.classList.remove('hidden');
  const loc = world.locations.find((l) => l.id === selectedWorldLocationId);
  if (!loc) return;
  editingLocation = structuredClone(loc);
  $('wb-location-editor-title')!.textContent = `Edit: ${loc.name}`;
  $('wb-loc-id')!.value = loc.id;
  $('wb-loc-name')!.value = loc.name;
  $('wb-loc-desc')!.value = loc.shortDescription ?? '';
  $('wb-loc-access')!.value = loc.access;
  $('wb-loc-gridx')!.value = String(loc.gridPosition?.x ?? 0);
  $('wb-loc-gridy')!.value = String(loc.gridPosition?.y ?? 0);
  $('wb-loc-width')!.value = String(loc.roomOutline?.width ?? 10);
  $('wb-loc-height')!.value = String(loc.roomOutline?.height ?? 8);
  $('wb-loc-locked')!.value = String(loc.lock.isLocked);
  $('wb-loc-keys')!.value = loc.lock.allowedKeyIds.join(', ');
  // Population schedule
  $('wb-loc-pop')!.innerHTML = loc.populationSchedule.map((val, i) =>
    `<input type="number" min="0" max="10" value="${val}" data-pop-hour="${i}" aria-label="Hour ${i} population" />`
  ).join('');
  // Objects
  renderWorldBuilderLocationObjects(loc);
}

function renderWorldBuilderLocationObjects(loc: typeof world.locations[number]): void {
  const container = $('wb-loc-objects')!;
  container.innerHTML = (loc.objects ?? []).map((obj, i) =>
    `<div class="wb-obj-item"><input value="${escapeHtml(obj.name ?? '')}" data-obj-name="${i}" placeholder="Object name" /><input value="${escapeHtml(obj.description ?? '')}" data-obj-desc="${i}" placeholder="Description" /><button class="btn btn-xs wb-obj-remove" data-obj-index="${i}">✕</button></div>`
  ).join('') || '<p class="muted">No objects defined.</p>';
  container.querySelectorAll<HTMLButtonElement>('.wb-obj-remove').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.objIndex);
      if (editingLocation && editingLocation.objects) {
        editingLocation.objects.splice(idx, 1);
        renderWorldBuilderLocationObjects(editingLocation);
      }
    });
  });
}

function renderWorldBuilderConnectionList(): void {
  $('wb-connection-list')!.innerHTML = world.connections.map((conn) => {
    const fromLoc = world.locations.find((l) => l.id === conn.fromLocationId);
    const toLoc = world.locations.find((l) => l.id === conn.toLocationId);
    return `<button class="wb-lorebook-item${selectedWorldConnectionId === conn.id ? ' selected' : ''}" data-wb-conn="${escapeHtml(conn.id)}"><strong>${escapeHtml(fromLoc?.name ?? conn.fromLocationId)} → ${escapeHtml(toLoc?.name ?? conn.toLocationId)}</strong><span class="wb-lorebook-meta"> · ${escapeHtml(conn.type)} · ${conn.travelMinutes}m${conn.bidirectional ? '' : ' (one-way)'}</span></button>`;
  }).join('') || '<p class="muted">No connections yet.</p>';
  $('wb-connection-list')!.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-wb-conn]');
    if (!btn) return;
    selectedWorldConnectionId = btn.dataset.wbConn!;
    renderWorldBuilderConnectionList();
    renderWorldBuilderConnectionEditor();
  });
}

function renderWorldBuilderConnectionEditor(): void {
  const editor = $('wb-connection-editor')!;
  if (!selectedWorldConnectionId) { editor.classList.add('hidden'); return; }
  editor.classList.remove('hidden');
  const conn = world.connections.find((c) => c.id === selectedWorldConnectionId);
  if (!conn) return;
  editingConnection = structuredClone(conn);
  $('wb-connection-editor-title')!.textContent = `Edit: ${conn.id}`;
  $('wb-conn-id')!.value = conn.id;
  // Populate location dropdowns
  const locOptions = world.locations.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`).join('');
  $('wb-conn-from')!.innerHTML = locOptions;
  $('wb-conn-to')!.innerHTML = locOptions;
  $('wb-conn-from')!.value = conn.fromLocationId;
  $('wb-conn-to')!.value = conn.toLocationId;
  $('wb-conn-type')!.value = conn.type;
  $('wb-conn-travel')!.value = String(conn.travelMinutes);
  $('wb-conn-bidi')!.value = String(conn.bidirectional);
}

function renderWorldBuilderLorebookList(): void {
  const entries = world.lorebook ?? [];
  $('wb-lorebook-list')!.innerHTML = entries.map((entry) =>
    `<div class="wb-lorebook-item${selectedWorldLorebookId === entry.id ? ' selected' : ''}" data-wb-lb="${escapeHtml(entry.id)}"><div class="wb-lorebook-title">${escapeHtml(entry.title ?? entry.id)}</div><div class="wb-lorebook-meta">${escapeHtml(entry.category ?? 'world')} · ${entry.keywords?.length ? entry.keywords.join(', ') : 'no keywords'}</div></div>`
  ).join('') || '<p class="muted">No lorebook entries yet.</p>';
  $('wb-lorebook-list')!.addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-wb-lb]');
    if (!item) return;
    selectedWorldLorebookId = item.dataset.wbLb!;
    renderWorldBuilderLorebookList();
    renderWorldBuilderLorebookEditor();
  });
}

function renderWorldBuilderLorebookEditor(): void {
  const editor = $('wb-lorebook-editor')!;
  if (!selectedWorldLorebookId) { editor.classList.add('hidden'); return; }
  editor.classList.remove('hidden');
  const entry = (world.lorebook ?? []).find((e) => e.id === selectedWorldLorebookId);
  if (!entry) return;
  editingLorebook = structuredClone(entry);
  $('wb-lorebook-editor-title')!.textContent = `Edit: ${entry.title ?? entry.id}`;
  $('wb-lb-id')!.value = entry.id;
  $('wb-lb-title')!.value = entry.title ?? '';
  $('wb-lb-content')!.value = entry.content;
  $('wb-lb-category')!.value = entry.category ?? 'world';
  $('wb-lb-keywords')!.value = (entry.keywords ?? []).join(', ');
  $('wb-lb-aliases')!.value = (entry.aliases ?? []).join(', ');
  $('wb-lb-exclusions')!.value = (entry.exclusions ?? []).join(', ');
  $('wb-lb-accesstags')!.value = (entry.accessTags ?? []).join(', ');
  $('wb-lb-classified')!.value = String(entry.classified ?? false);
}

function renderWorldBuilderDoorList(): void {
  const locSelect = $('wb-door-location')!;
  locSelect.innerHTML = world.locations.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`).join('');
  const locId = locSelect.value;
  const loc = world.locations.find((l) => l.id === locId);
  const doors = loc?.doors ?? [];
  $('wb-door-list')!.innerHTML = doors.length
    ? doors.map((d, i) => `<div class="wb-lorebook-item"><strong>Door ${i + 1}</strong><span class="wb-lorebook-meta"> · Wall: ${d.wall ?? 'N/A'} · Position: ${d.position ?? 'N/A'} · To: ${d.toLocationId ?? 'N/A'}</span></div>`).join('')
    : '<p class="muted">No doors defined for this location.</p>';
}

function renderWorldBuilderTemplates(): void {
  const templates = [
    {
      name: 'Cafeteria',
      desc: 'A communal dining hall with tables, a serving counter, and a kitchen entrance.',
      location: { id: 'cafeteria', name: 'Cafeteria', shortDescription: 'A communal dining hall with tables and a serving counter.', access: 'public', gridPosition: { x: 0, y: 0 }, roomOutline: { width: 12, height: 8 }, populationSchedule: Array(24).fill(0).map((_, i) => [0, 0, 0, 0, 0, 0, 1, 3, 5, 7, 8, 6, 4, 3, 5, 7, 8, 6, 4, 3, 2, 1, 0, 0][i] ?? 0), lock: { isLocked: false, allowedKeyIds: [] }, objects: [{ id: 'tables', name: 'Dining tables', description: 'Wooden tables with chairs.', state: 'available' }, { id: 'counter', name: 'Serving counter', description: 'A long counter with food warmers.', state: 'available' }, { id: 'kitchen-door', name: 'Kitchen door', description: 'A heavy door leading to the kitchen.', state: 'available' }] },
      connections: [{ id: 'caf-hall', fromLocationId: 'cafeteria', toLocationId: 'hallway', bidirectional: true, type: 'interior' as const, travelMinutes: 1 }]
    },
    {
      name: 'Bar',
      desc: 'A cozy bar with a counter, stools, and a back room for the bartender.',
      location: { id: 'bar', name: 'The Rusty Anchor Bar', shortDescription: 'A cozy bar with dim lighting and a well-stocked counter.', access: 'public', gridPosition: { x: 1, y: 0 }, roomOutline: { width: 10, height: 7 }, populationSchedule: Array(24).fill(0).map((_, i) => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 5, 6, 5, 4, 2, 0][i] ?? 0), lock: { isLocked: false, allowedKeyIds: [] }, objects: [{ id: 'bar-counter', name: 'Bar counter', description: 'A polished wooden bar with stools.', state: 'available' }, { id: 'shelves', name: 'Liquor shelves', description: 'Rows of bottles behind the counter.', state: 'available' }] },
      connections: [{ id: 'bar-hall', fromLocationId: 'bar', toLocationId: 'hallway', bidirectional: true, type: 'interior' as const, travelMinutes: 1 }]
    },
    {
      name: 'Bedroom',
      desc: 'A private bedroom with a bed, wardrobe, and desk.',
      location: { id: 'bedroom', name: 'Bedroom', shortDescription: 'A quiet private bedroom.', access: 'private', gridPosition: { x: 0, y: 1 }, roomOutline: { width: 8, height: 6 }, populationSchedule: Array(24).fill(0).map((_, i) => [8, 8, 8, 8, 8, 8, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 8][i] ?? 0), lock: { isLocked: true, allowedKeyIds: ['bedroom-key'] }, objects: [{ id: 'bed', name: 'Bed', description: 'A comfortable single bed.', state: 'available' }, { id: 'wardrobe', name: 'Wardrobe', description: 'A wooden wardrobe for clothes.', state: 'available' }, { id: 'desk', name: 'Desk', description: 'A small desk with a chair.', state: 'available' }] },
      connections: [{ id: 'bed-hall', fromLocationId: 'bedroom', toLocationId: 'hallway', bidirectional: true, type: 'interior' as const, travelMinutes: 1 }]
    }
  ];
  $('wb-templates-list')!.innerHTML = templates.map((t) =>
    `<div class="wb-template-item" data-wb-template="${t.location.id}"><div class="wb-template-name">${escapeHtml(t.name)}</div><div class="wb-template-desc">${escapeHtml(t.desc)}</div><button class="btn btn-sm" style="margin-top:6px" data-wb-add-template="${t.location.id}">Add to World</button></div>`
  ).join('');
  $('wb-templates-list')!.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-wb-add-template]');
    if (!btn) return;
    const templateId = btn.dataset.wbAddTemplate!;
    const template = templates.find((t) => t.location.id === templateId);
    if (!template) return;
    // Check if already exists
    if (world.locations.some((l) => l.id === template.location.id)) {
      alert(`Location "${template.location.name}" already exists in the world.`);
      return;
    }
    // Add location
    world.locations.push(structuredClone(template.location));
    // Add connections
    for (const conn of template.connections) {
      if (!world.connections.some((c) => c.id === conn.id)) {
        world.connections.push(structuredClone(conn));
      }
    }
    incrementWorldRevision();
    renderWorldBuilderMap();
    renderWorldBuilderLocationList();
    renderWorldBuilderConnectionList();
    renderWorldBuilderTemplates();
    $('wb-validation-results')!.innerHTML = `<div class="wb-validation-issue success">Added "${template.name}" to the world.</div>`;
  });
}

function runWorldValidation(): void {
  const issues = validateWorldPackage(world);
  const container = $('wb-validation-results')!;
  if (issues.length === 0) {
    container.innerHTML = '<div class="wb-validation-issue success">✅ World package is valid. No issues found.</div>';
  } else {
    container.innerHTML = issues.map((issue) =>
      `<div class="wb-validation-issue error">⚠ ${escapeHtml(issue.code)}: ${escapeHtml(issue.message)}</div>`
    ).join('');
  }
}

function exportWorldJson(): void {
  const json = JSON.stringify(world, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${world.id}-world-v${world.revision}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Draft Generation (T5-03) ─────────────────────────────────────────────────

/** Seeded PRNG (mulberry32) for deterministic procedural generation. */
function createRng(seed: number): () => number {
  let s = seed;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Simple hash function to convert a seed string to a 32-bit integer. */
function stringToHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return Math.abs(hash) || 1;
}

const LOCATION_THEMES: Record<string, { adjectives: string[]; nouns: string[]; descriptions: string[]; populationPattern: number[] }> = {
  default: {
    adjectives: ['Grand', 'Cozy', 'Ancient', 'Modern', 'Quiet', 'Bustling', 'Hidden', 'Central', 'Rustic', 'Elegant'],
    nouns: ['Hall', 'Garden', 'Tower', 'Market', 'Library', 'Workshop', 'Courtyard', 'Archive', 'Sanctum', 'Atrium'],
    descriptions: [
      'A spacious room with high ceilings and large windows letting in natural light.',
      'A compact but well-organized space with shelves lining the walls.',
      'An open area with a central feature surrounded by smaller alcoves.',
      'A dimly lit room with a warm, inviting atmosphere.',
      'A bright, airy space with polished floors and minimal furnishings.'
    ],
    populationPattern: [0, 0, 0, 0, 0, 0, 1, 3, 5, 7, 8, 6, 4, 3, 5, 7, 8, 6, 4, 3, 2, 1, 0, 0]
  }
};

function generateLocationName(rng: () => number, existingIds: Set<string>): string {
  const theme = LOCATION_THEMES.default;
  const adj = theme.adjectives[Math.floor(rng() * theme.adjectives.length)];
  const noun = theme.nouns[Math.floor(rng() * theme.nouns.length)];
  let name = `${adj} ${noun}`;
  let suffix = 1;
  while (existingIds.has(name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''))) {
    name = `${adj} ${noun} ${suffix}`;
    suffix++;
  }
  return name;
}

function generateLocation(theme: string, rng: () => number, existingIds: Set<string>, index: number): typeof world.locations[number] {
  const t = LOCATION_THEMES.default;
  const name = generateLocationName(rng, existingIds);
  const id = `gen-loc-${Date.now()}-${index}`;
  const desc = t.descriptions[Math.floor(rng() * t.descriptions.length)];
  const isPrivate = rng() > 0.6;
  const gridX = index % 4;
  const gridY = Math.floor(index / 4);
  return {
    id,
    name,
    shortDescription: desc,
    access: isPrivate ? 'private' : 'public',
    gridPosition: { x: gridX, y: gridY },
    roomOutline: { width: 8 + Math.floor(rng() * 8), height: 6 + Math.floor(rng() * 6) },
    doors: [],
    populationSchedule: t.populationPattern.slice(),
    lock: { isLocked: isPrivate, allowedKeyIds: isPrivate ? [`key-${id}`] : [] },
    objects: Array.from({ length: 1 + Math.floor(rng() * 3) }, (_, i) => ({
      id: `${id}-obj-${i}`,
      name: `Object ${i + 1}`,
      description: 'An object in this location.',
      state: 'available'
    }))
  };
}

function generateConnections(locations: typeof world.locations[number][], rng: () => number): typeof world.connections[number][] {
  const connections: typeof world.connections[number][] = [];
  const types: Array<'interior' | 'building' | 'outdoor' | 'long_distance' | 'special'> = ['interior', 'building', 'outdoor', 'long_distance', 'special'];
  // Connect each location to 1-3 others
  for (let i = 0; i < locations.length; i++) {
    const numConnections = 1 + Math.floor(rng() * 3);
    for (let j = 0; j < numConnections; j++) {
      const target = Math.floor(rng() * locations.length);
      if (target === i) continue;
      const existing = connections.some(c =>
        (c.fromLocationId === locations[i].id && c.toLocationId === locations[target].id) ||
        (c.fromLocationId === locations[target].id && c.toLocationId === locations[i].id)
      );
      if (existing) continue;
      const type = types[Math.floor(rng() * types.length)];
      const travelMinutes = type === 'interior' ? 1 : type === 'building' ? 2 : type === 'outdoor' ? 5 : type === 'long_distance' ? 30 : 1;
      connections.push({
        id: `gen-conn-${Date.now()}-${i}-${target}`,
        fromLocationId: locations[i].id,
        toLocationId: locations[target].id,
        bidirectional: rng() > 0.3,
        type,
        travelMinutes
      });
    }
  }
  return connections;
}

function generateDraft(mode: 'location' | 'full_world', theme: string, targetLocation: string, seed?: string): WorldDraft {
  const effectiveSeed = seed ? stringToHash(seed) : Date.now();
  const rng = createRng(effectiveSeed);
  const existingIds = new Set(world.locations.map(l => l.id));
  const locations: typeof world.locations[number][] = [];
  const connections: typeof world.connections[number][] = [];

  if (mode === 'location') {
    const loc = generateLocation(theme, rng, existingIds, 0);
    if (targetLocation) {
      loc.id = `gen-${targetLocation}`;
      loc.name = targetLocation;
    }
    locations.push(loc);
    // Connect to existing locations if any
    if (world.locations.length > 0) {
      const target = world.locations[Math.floor(rng() * world.locations.length)];
      connections.push({
        id: `gen-conn-${Date.now()}`,
        fromLocationId: loc.id,
        toLocationId: target.id,
        bidirectional: true,
        type: 'interior',
        travelMinutes: 1
      });
    }
  } else {
    const count = 5 + Math.floor(rng() * 4); // 5-8 locations
    for (let i = 0; i < count; i++) {
      locations.push(generateLocation(theme, rng, existingIds, i));
    }
    // Connect to existing locations
    for (const loc of locations) {
      if (world.locations.length > 0 && rng() > 0.5) {
        const target = world.locations[Math.floor(rng() * world.locations.length)];
        connections.push({
          id: `gen-conn-${Date.now()}-${loc.id}`,
          fromLocationId: loc.id,
          toLocationId: target.id,
          bidirectional: true,
          type: 'outdoor',
          travelMinutes: 5
        });
      }
    }
    connections.push(...generateConnections(locations, rng));
  }

  return {
    locations: locations.map(l => ({ ...l })),
    connections: connections.map(c => ({ ...c })),
    lorebook: []
  };
}

function renderDraftPreview(): void {
  if (!worldDraft) return;
  const container = $('wb-draft-content')!;
  let html = '';

  html += '<div class="wb-draft-section"><h5>Locations (' + worldDraft.locations.length + ')</h5><pre>';
  for (const loc of worldDraft.locations) {
    html += `  - ${loc.name} (${loc.id}) [${loc.access}] Pop: ${loc.populationSchedule?.[8] ?? 0}\n`;
  }
  html += '</pre></div>';

  html += '<div class="wb-draft-section"><h5>Connections (' + worldDraft.connections.length + ')</h5><pre>';
  for (const conn of worldDraft.connections) {
    html += `  - ${conn.fromLocationId} → ${conn.toLocationId} [${conn.type}] ${conn.travelMinutes}m${conn.bidirectional ? '' : ' (one-way)'}\n`;
  }
  html += '</pre></div>';

  container.innerHTML = html;

  // Validate draft
  const validationContainer = $('wb-draft-validation')!;
  const issues = validateWorldPackage({
    ...world,
    locations: [...world.locations, ...worldDraft.locations as any],
    connections: [...world.connections, ...worldDraft.connections as any]
  });
  if (issues.length === 0) {
    validationContainer.innerHTML = '<div class="wb-validation-issue success">✅ Draft is valid. No issues found.</div>';
  } else {
    validationContainer.innerHTML = issues.slice(0, 5).map((issue) =>
      `<div class="wb-validation-issue error">⚠ ${escapeHtml(issue.code)}: ${escapeHtml(issue.message)}</div>`
    ).join('') + (issues.length > 5 ? `<div class="muted" style="margin-top:4px">...and ${issues.length - 5} more issues</div>` : '');
  }

  $('wb-draft-preview')!.classList.remove('hidden');
}

function acceptDraft(): void {
  if (!worldDraft) return;
  if (!confirm(`Accept draft? This will add ${worldDraft.locations.length} location(s) and ${worldDraft.connections.length} connection(s) to the world.`)) return;

  world.locations.push(...(worldDraft.locations as any));
  world.connections.push(...(worldDraft.connections as any));
  incrementWorldRevision();
  clearDraft();
  renderWorldBuilderMap();
  renderWorldBuilderLocationList();
  renderWorldBuilderConnectionList();
  $('wb-validation-results')!.innerHTML = `<div class="wb-validation-issue success">✅ Draft accepted. Added ${worldDraft.locations.length} location(s) and ${worldDraft.connections.length} connection(s).</div>`;
}

function rejectDraft(): void {
  clearDraft();
}

function clearDraft(): void {
  worldDraft = null;
  $('wb-draft-preview')!.classList.add('hidden');
  $('wb-draft-content')!.innerHTML = '';
  $('wb-draft-validation')!.innerHTML = '';
}

// ── Import/Export (T5-03) ────────────────────────────────────────────────────

function exportPreset(): void {
  if (!currentPreset) {
    currentPreset = {
      formatVersion: '1.0.0',
      name: `${world.id}-preset`,
      modelAssignments: {},
      baseSpeed: world.settings?.baseSpeed ?? 1,
      autoPauseOnInput: world.settings?.autoPauseOnInput ?? false
    };
  }
  const json = exportPresetJson(currentPreset);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentPreset.name}-preset.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importWorldPackage(file: File): void {
  const statusEl = $('wb-import-world-status')!;
  statusEl.textContent = 'Reading file...';
  statusEl.className = 'muted';

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = reader.result as string;
      const parsed = JSON.parse(text);
      const imported = importWorldPackageJson(text);
      statusEl.textContent = `✅ World package imported: "${imported.name}" (v${imported.formatVersion}, ${imported.locations.length} locations, ${imported.connections.length} connections). Use the "Accept Draft" flow to apply it.`;
      statusEl.className = 'muted';

      // Store as draft for review
      worldDraft = {
        locations: imported.locations.map((l: any) => ({ ...l })),
        connections: imported.connections.map((c: any) => ({ ...c })),
        lorebook: (imported.lorebook ?? []).map((l: any) => ({ ...l }))
      };
      renderDraftPreview();
      // Switch to Generate tab to show the draft
      document.querySelector('[data-world-tab="generate"]')?.click();
    } catch (error) {
      statusEl.textContent = `❌ Failed to import: ${error instanceof Error ? error.message : String(error)}`;
      statusEl.className = 'muted';
    }
  };
  reader.onerror = () => {
    statusEl.textContent = '❌ Failed to read file.';
    statusEl.className = 'muted';
  };
  reader.readAsText(file);
}

function importPreset(file: File): void {
  const statusEl = $('wb-import-preset-status')!;
  statusEl.textContent = 'Reading file...';
  statusEl.className = 'muted';

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = reader.result as string;
      const preset = importPresetJson(text);
      currentPreset = preset;
      statusEl.textContent = `✅ Preset imported: "${preset.name}" (v${preset.formatVersion}). Use "Export Preset JSON" to save it.`;
      statusEl.className = 'muted';
    } catch (error) {
      statusEl.textContent = `❌ Failed to import: ${error instanceof Error ? error.message : String(error)}`;
      statusEl.className = 'muted';
    }
  };
  reader.onerror = () => {
    statusEl.textContent = '❌ Failed to read file.';
    statusEl.className = 'muted';
  };
  reader.readAsText(file);
}

function confirmDestructiveChange(action: string, callback: () => void): void {
  if (confirm(`This will ${action}. Continue?`)) callback();
}

// ── World Builder Event Bindings ─────────────────────────────────────────────

function bindWorldBuilderEvents(): void {
  // Tab switching
  document.querySelectorAll<HTMLButtonElement>('[data-world-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const tab = button.dataset.worldTab!;
      document.querySelectorAll<HTMLButtonElement>('[data-world-tab]').forEach((b) => {
        b.classList.toggle('active', b === button);
        b.setAttribute('aria-selected', String(b === button));
      });
      document.querySelectorAll<HTMLElement>('.world-tab-content').forEach((content) => {
        content.classList.toggle('hidden', content.id !== `wtab-content-${tab}`);
      });
    });
  });

  // Open/Close
  $('btn-world')!.addEventListener('click', () => {
    if (worldBuilderOpen) closeWorldBuilder();
    else openWorldBuilder();
  });
  $('btn-close-world-builder')!.addEventListener('click', closeWorldBuilder);
  $('wb-btn-close')!.addEventListener('click', closeWorldBuilder);

  // Location editor
  $('wb-btn-add-location')!.addEventListener('click', () => {
    const id = `location-${Date.now()}`;
    const newLoc = {
      id,
      name: 'New Location',
      shortDescription: '',
      access: 'public',
      gridPosition: { x: 0, y: 0 },
      roomOutline: { width: 10, height: 8 },
      doors: [],
      populationSchedule: Array(24).fill(1),
      lock: { isLocked: false, allowedKeyIds: [] },
      objects: []
    };
    world.locations.push(newLoc);
    selectedWorldLocationId = id;
    incrementWorldRevision();
    renderWorldBuilderMap();
    renderWorldBuilderLocationList();
    renderWorldBuilderLocationEditor();
  });

  $('wb-btn-new-location')!.addEventListener('click', () => {
    const id = `location-${Date.now()}`;
    const newLoc = {
      id,
      name: 'New Location',
      shortDescription: '',
      access: 'public',
      gridPosition: { x: 0, y: 0 },
      roomOutline: { width: 10, height: 8 },
      doors: [],
      populationSchedule: Array(24).fill(1),
      lock: { isLocked: false, allowedKeyIds: [] },
      objects: []
    };
    world.locations.push(newLoc);
    selectedWorldLocationId = id;
    incrementWorldRevision();
    renderWorldBuilderMap();
    renderWorldBuilderLocationList();
    renderWorldBuilderLocationEditor();
  });

  $('wb-btn-delete-location')!.addEventListener('click', () => {
    if (!selectedWorldLocationId) return;
    confirmDestructiveChange(`delete location "${world.locations.find((l) => l.id === selectedWorldLocationId)?.name}" and all its connections`, () => {
      world.locations = world.locations.filter((l) => l.id !== selectedWorldLocationId);
      world.connections = world.connections.filter((c) => c.fromLocationId !== selectedWorldLocationId && c.toLocationId !== selectedWorldLocationId);
      selectedWorldLocationId = '';
      incrementWorldRevision();
      renderWorldBuilderMap();
      renderWorldBuilderLocationList();
      renderWorldBuilderConnectionList();
      renderWorldBuilderLocationEditor();
    });
  });

  $('wb-loc-save')!.addEventListener('click', () => {
    if (!editingLocation || !selectedWorldLocationId) return;
    editingLocation.name = $('wb-loc-name')!.value || editingLocation.name;
    editingLocation.shortDescription = $('wb-loc-desc')!.value;
    editingLocation.access = $('wb-loc-access')!.value as 'public' | 'private';
    editingLocation.gridPosition = {
      x: Number($('wb-loc-gridx')!.value) || 0,
      y: Number($('wb-loc-gridy')!.value) || 0
    };
    editingLocation.roomOutline = {
      width: Number($('wb-loc-width')!.value) || 10,
      height: Number($('wb-loc-height')!.value) || 8
    };
    editingLocation.lock.isLocked = $('wb-loc-locked')!.value === 'true';
    editingLocation.lock.allowedKeyIds = $('wb-loc-keys')!.value.split(',').map((s) => s.trim()).filter(Boolean);
    // Population schedule
    const popInputs = $('wb-loc-pop')!.querySelectorAll<HTMLInputElement>('[data-pop-hour]');
    popInputs.forEach((input) => {
      const hour = Number(input.dataset.popHour);
      const val = Math.max(0, Math.min(10, Number(input.value) || 0));
      editingLocation.populationSchedule[hour] = val;
    });
    // Apply to world
    const idx = world.locations.findIndex((l) => l.id === selectedWorldLocationId);
    if (idx !== -1) world.locations[idx] = structuredClone(editingLocation);
    incrementWorldRevision();
    renderWorldBuilderMap();
    renderWorldBuilderLocationList();
  });

  $('wb-loc-cancel')!.addEventListener('click', () => {
    editingLocation = null;
    renderWorldBuilderLocationEditor();
  });

  $('wb-obj-add')!.addEventListener('click', () => {
    if (!editingLocation) return;
    editingLocation.objects.push({ id: `obj-${Date.now()}`, name: 'New Object', description: '' });
    renderWorldBuilderLocationObjects(editingLocation);
  });

  // Connection editor
  $('wb-btn-new-connection')!.addEventListener('click', () => {
    if (world.locations.length < 2) {
      alert('Need at least 2 locations to create a connection.');
      return;
    }
    const id = `conn-${Date.now()}`;
    const newConn = {
      id,
      fromLocationId: world.locations[0]!.id,
      toLocationId: world.locations[1]!.id,
      bidirectional: true,
      type: 'interior' as const,
      travelMinutes: 1
    };
    world.connections.push(newConn);
    selectedWorldConnectionId = id;
    incrementWorldRevision();
    renderWorldBuilderMap();
    renderWorldBuilderConnectionList();
    renderWorldBuilderConnectionEditor();
  });

  $('wb-conn-save')!.addEventListener('click', () => {
    if (!editingConnection || !selectedWorldConnectionId) return;
    editingConnection.fromLocationId = $('wb-conn-from')!.value;
    editingConnection.toLocationId = $('wb-conn-to')!.value;
    editingConnection.type = $('wb-conn-type')!.value as typeof editingConnection.type;
    editingConnection.travelMinutes = Math.max(1, Number($('wb-conn-travel')!.value) || 1);
    editingConnection.bidirectional = $('wb-conn-bidi')!.value === 'true';
    const idx = world.connections.findIndex((c) => c.id === selectedWorldConnectionId);
    if (idx !== -1) world.connections[idx] = structuredClone(editingConnection);
    incrementWorldRevision();
    renderWorldBuilderMap();
    renderWorldBuilderConnectionList();
  });

  $('wb-conn-cancel')!.addEventListener('click', () => {
    editingConnection = null;
    renderWorldBuilderConnectionEditor();
  });

  // Lorebook editor
  $('wb-btn-new-lorebook')!.addEventListener('click', () => {
    const id = `lorebook-${Date.now()}`;
    const newEntry = {
      id,
      title: 'New Lore Entry',
      content: '',
      category: 'world' as const,
      keywords: [],
      aliases: [],
      exclusions: [],
      accessTags: [],
      classified: false
    };
    if (!world.lorebook) world.lorebook = [];
    world.lorebook.push(newEntry);
    selectedWorldLorebookId = id;
    incrementWorldRevision();
    renderWorldBuilderLorebookList();
    renderWorldBuilderLorebookEditor();
  });

  $('wb-lb-save')!.addEventListener('click', () => {
    if (!editingLorebook || !selectedWorldLorebookId) return;
    editingLorebook.title = $('wb-lb-title')!.value || editingLorebook.title;
    editingLorebook.content = $('wb-lb-content')!.value;
    editingLorebook.category = $('wb-lb-category')!.value as typeof editingLorebook.category;
    editingLorebook.keywords = $('wb-lb-keywords')!.value.split(',').map((s) => s.trim()).filter(Boolean);
    editingLorebook.aliases = $('wb-lb-aliases')!.value.split(',').map((s) => s.trim()).filter(Boolean);
    editingLorebook.exclusions = $('wb-lb-exclusions')!.value.split(',').map((s) => s.trim()).filter(Boolean);
    editingLorebook.accessTags = $('wb-lb-accesstags')!.value.split(',').map((s) => s.trim()).filter(Boolean);
    editingLorebook.classified = $('wb-lb-classified')!.value === 'true';
    const idx = (world.lorebook ?? []).findIndex((e) => e.id === selectedWorldLorebookId);
    if (idx !== -1) world.lorebook![idx] = structuredClone(editingLorebook);
    incrementWorldRevision();
    renderWorldBuilderLorebookList();
  });

  $('wb-lb-cancel')!.addEventListener('click', () => {
    editingLorebook = null;
    renderWorldBuilderLorebookEditor();
  });

  // Validation
  $('wb-btn-run-validation')!.addEventListener('click', runWorldValidation);

  // Export
  $('wb-btn-export')!.addEventListener('click', exportWorldJson);

  // Generate tab
  $('wb-btn-generate')!.addEventListener('click', () => {
    const mode = ($('wb-gen-mode') as HTMLSelectElement).value as 'location' | 'full_world';
    const theme = ($('wb-gen-theme') as HTMLInputElement).value.trim() || 'default';
    const seed = ($('wb-gen-seed') as HTMLInputElement).value.trim();
    const target = ($('wb-gen-target') as HTMLInputElement).value.trim();
    try {
      worldDraft = generateDraft(mode, theme, target, seed || undefined);
      renderDraftPreview();
    } catch (error) {
      $('wb-draft-validation')!.innerHTML = `<div class="wb-validation-issue error">❌ Generation failed: ${error instanceof Error ? error.message : String(error)}</div>`;
      $('wb-draft-preview')!.classList.remove('hidden');
    }
  });

  $('wb-btn-clear-draft')!.addEventListener('click', clearDraft);
  $('wb-btn-accept-draft')!.addEventListener('click', acceptDraft);
  $('wb-btn-reject-draft')!.addEventListener('click', rejectDraft);

  // Import/Export tab
  $('wb-btn-export-world')!.addEventListener('click', exportWorldJson);
  $('wb-btn-export-preset')!.addEventListener('click', exportPreset);

  $('wb-import-world-file')!.addEventListener('change', (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    importWorldPackage(file);
    (event.target as HTMLInputElement).value = '';
  });

  $('wb-import-preset-file')!.addEventListener('change', (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    importPreset(file);
    (event.target as HTMLInputElement).value = '';
  });

  // Door location change
  $('wb-door-location')!.addEventListener('change', renderWorldBuilderDoorList);
}

function bindEvents(): void {
  const beginResize = (side: 'roster' | 'drawer', event: PointerEvent) => {
    if (window.matchMedia('(max-width: 760px)').matches || event.button !== 0) return;
    const startX = event.clientX;
    const startWidth = layoutPreferences.panelWidths[side];
    const resize = (move: PointerEvent) => {
      const delta = move.clientX - startX;
      const next = side === 'roster' ? startWidth + delta : startWidth - delta;
      layoutPreferences.panelWidths[side] = Math.min(side === 'roster' ? 420 : 480, Math.max(side === 'roster' ? 160 : 200, next));
      applyLayoutPreferences();
    };
    const finish = () => {
      window.removeEventListener('pointermove', resize);
      window.removeEventListener('pointerup', finish);
      saveLayoutPreferences();
    };
    window.addEventListener('pointermove', resize);
    window.addEventListener('pointerup', finish, { once: true });
  };
  document.querySelector('.panel-left')?.addEventListener('pointerdown', (event: PointerEvent) => {
    const panel = event.currentTarget as HTMLElement;
    if (event.clientX >= panel.getBoundingClientRect().right - 8) beginResize('roster', event);
  });
  document.querySelector('.panel-right')?.addEventListener('pointerdown', (event: PointerEvent) => {
    const panel = event.currentTarget as HTMLElement;
    if (event.clientX <= panel.getBoundingClientRect().left + 8) beginResize('drawer', event);
  });
  $('btn-roster-toggle').addEventListener('click', () => { layoutPreferences.rosterVisible = !layoutPreferences.rosterVisible; $('btn-roster-toggle').setAttribute('aria-pressed', String(layoutPreferences.rosterVisible)); saveLayoutPreferences(); render(); });
  $('btn-drawer-toggle').addEventListener('click', () => { layoutPreferences.drawerVisible = !layoutPreferences.drawerVisible; $('btn-drawer-toggle').setAttribute('aria-pressed', String(layoutPreferences.drawerVisible)); saveLayoutPreferences(); render(); });
  $('btn-compact-toggle').addEventListener('click', () => { layoutPreferences.compactMode = !layoutPreferences.compactMode; $('btn-compact-toggle').setAttribute('aria-pressed', String(layoutPreferences.compactMode)); saveLayoutPreferences(); render(); });
  $('btn-diagnostics').addEventListener('click', () => {
    const panel = $('diagnostics-panel');
    const opening = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !opening);
    $('btn-diagnostics').setAttribute('aria-expanded', String(opening));
    if (opening) renderDiagnostics();
  });
  $('btn-close-diagnostics').addEventListener('click', () => { $('diagnostics-panel').classList.add('hidden'); $('btn-diagnostics').setAttribute('aria-expanded', 'false'); });
  $('debug-force-wake').addEventListener('click', () => {
    const id = selectedTarget && app.trackers.getCharacter(selectedTarget) ? selectedTarget : [...app.trackers.getAllCharacters()].find((entry) => entry.characterId !== 'player')?.characterId;
    const tracker = id ? app.trackers.getCharacter(id) : undefined;
    if (!tracker) { $('debug-status').textContent = 'No character is available to wake.'; return; }
    tracker.status = 'awake'; tracker.version += 1; app.trackers.setCharacter(tracker);
    app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'system', text: `Debug: force-woke ${labelFor(id!)}.`, timeLabel: app.clock.format().time });
    $('debug-status').textContent = `Force-woke ${labelFor(id!)}.`; render(); renderDiagnostics();
  });
  $('debug-toggle-fallback').addEventListener('click', () => {
    app.settings.noLlmMode = !app.settings.noLlmMode;
    $('debug-status').textContent = `No-LLM fallback ${app.settings.noLlmMode ? 'enabled' : 'disabled'}.`;
    render(); renderDiagnostics();
  });
  $('debug-advance').addEventListener('click', () => {
    app.advanceBySimulationMinutes(10);
    app.feed.push({ id: `feed-${app.feed.length + 1}`, kind: 'action', text: 'Debug: advanced the player clock by ten simulated minutes.', timeLabel: app.clock.format().time });
    $('debug-status').textContent = `Clock advanced to ${app.clock.format().time}.`; render(); renderDiagnostics();
  });
  $('debug-force-interaction').addEventListener('click', () => {
    const characterId = ($('debug-character-select') as HTMLSelectElement).value;
    const description = ($('debug-action-input') as HTMLInputElement).value;
    const committed = app.debugPerformCharacterAction(characterId, description);
    $('debug-status').textContent = committed ? `Forced interaction committed for ${labelFor(characterId)}.` : 'Could not commit the interaction. Choose a present, named character and enter an action.';
    render(); renderDiagnostics();
  });
  $('debug-freeze-schedule').addEventListener('click', () => {
    const characterId = ($('debug-character-select') as HTMLSelectElement).value;
    const frozen = !app.isScheduleFrozen(characterId);
    if (!app.setScheduleFrozen(characterId, frozen)) return;
    $('debug-status').textContent = `${labelFor(characterId)} schedule ${frozen ? 'frozen' : 'resumed'}.`;
    renderDiagnostics();
  });
  $('btn-save-game').addEventListener('click', () => {
    const name = prompt('Save name:', `Save ${new Date().toLocaleTimeString()}`);
    if (name === null) return;
    const id = app.saveGame(`save-${Date.now()}`, name);
    $('debug-status').textContent = `Saved "${name}" (${id}).`;
    renderSaveSelect();
  });
  $('btn-load-game').addEventListener('click', () => {
    const select = $('save-load-select') as HTMLSelectElement;
    const id = select.value;
    if (!id) { $('debug-status').textContent = 'No saves available to load.'; return; }
    if (!confirm(`Load save "${select.options[select.selectedIndex]?.text}"?`)) return;
    if (app.loadGame(id)) $('debug-status').textContent = `Loaded "${select.options[select.selectedIndex]?.text}".`;
    else $('debug-status').textContent = 'Failed to load save.';
    render();
  });
  $('debug-character-select').addEventListener('change', () => { if (!$('diagnostics-panel').classList.contains('hidden')) renderDiagnostics(); });
  $('prompt-retention-days').addEventListener('change', () => {
    const value = Number(($('prompt-retention-days') as HTMLSelectElement).value);
    if (value === 1 || value === 7 || value === 30) {
      promptRetentionDays = value;
      try { localStorage.setItem(PROMPT_RETENTION_KEY, String(value)); } catch { /* Retention remains active for this session. */ }
      readPromptLogs();
      renderDiagnostics();
    }
  });
  $('btn-pause').addEventListener('click', () => { app.setPaused(!app.clock.isPaused()); render(); });
  document.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((button) => button.addEventListener('click', () => { app.setSpeed(Number(button.dataset.speed) as 1 | 2 | 3 | 4); render(); }));
  $('btn-mode-toggle').addEventListener('click', () => { mode = mode === 'say' ? 'do' : 'say'; updateMode(); });
  $('btn-observer').addEventListener('click', () => { observer = !observer; $('btn-observer').classList.toggle('active', observer); $('btn-observer').setAttribute('aria-pressed', String(observer)); render(); });
  $('chk-show-thinks').addEventListener('change', (event) => { showThinks = (event.target as HTMLInputElement).checked; renderObserverGraph(); });
  document.querySelectorAll<HTMLButtonElement>('[data-observer-tab]').forEach((button) => button.addEventListener('click', () => {
    observerInspectorTab = button.dataset.observerTab as typeof observerInspectorTab;
    renderObserverGraph();
  }));
  $('observer-panel').querySelector('.observer-inspector-tabs')?.addEventListener('keydown', (event) => {
    if (!(event instanceof KeyboardEvent) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[data-observer-tab]')];
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    tabs[next]?.focus();
    tabs[next]?.click();
  });
  $('observer-world-map').addEventListener('focusin', () => { /* Keep keyboard focus independent of player controls. */ });
  $('btn-visualize-scene').addEventListener('click', () => {
    const targetLocationId = observerLocationId || app.getPlayerLocationId();
    const targetLocation = world.locations.find((item) => item.id === targetLocationId)!;
    const snapshot = {
      locationName: targetLocation.name,
      timeLabel: app.clock.format().time,
      characters: [...app.trackers.getAllCharacters()]
        .filter((tracker) => tracker.locationId === targetLocationId && !tracker.inTransit)
        .map((tracker) => ({ name: labelFor(tracker.characterId), outfit: tracker.outfit }))
    };
    const endpoint = app.settings.endpointUrl.replace(/\/$/, '');
    const model = app.settings.model;
    const apiKey = sessionApiKey;
    const result = $('observer-image-result');
    result.textContent = 'Requesting a scene image…';
    void generateSceneImageAsync(snapshot, async (prompt) => {
      if (!endpoint) throw new Error('Set an image endpoint in Settings first.');
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await fetch(`${endpoint}/images/generations`, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
          body: JSON.stringify({ model, prompt, n: 1, size: '1024x1024' })
        });
        if (!response.ok) throw new Error(`Image endpoint returned ${response.status}`);
        const payload = await response.json() as { data?: Array<{ url?: string; b64_json?: string }> };
        const image = payload.data?.[0];
        const url = image?.url ?? (image?.b64_json ? `data:image/png;base64,${image.b64_json}` : undefined);
        if (!url) throw new Error('The endpoint returned no image.');
        return url;
      } finally { window.clearTimeout(timeoutId); }
    }).then((imageResult) => {
      if (imageResult.status === 'degraded') { result.textContent = `Image unavailable: ${imageResult.error ?? 'request failed'}`; return; }
      result.innerHTML = `<img class="observer-generated-image" alt="Generated view of ${escapeHtml(targetLocation.name)}" src="${escapeHtml(imageResult.imageUrl!)}"/><span>Scene snapshot at ${escapeHtml(snapshot.timeLabel)}</span>`;
    });
  });
  $('observer-world-map').addEventListener('click', (event) => {
    const node = (event.target as HTMLElement).closest<HTMLElement>('[data-observe-location]');
    if (!node) return;
    observerLocationId = node.dataset.observeLocation!;
    render();
  });
  $('target-select').addEventListener('change', (event) => { selectedTarget = (event.target as HTMLSelectElement).value; render(); });
  $('scene-exits').addEventListener('click', (event) => { const button = (event.target as HTMLElement).closest<HTMLElement>('[data-destination]'); if (!button) return; if (observer) { observerLocationId = button.dataset.destination!; render(); } else if (app.movePlayer(button.dataset.destination!)) { selectedTarget = ''; visitSeed++; arrivingPlayer = true; render(); } else render(); });
  $('world-locations').addEventListener('click', (event) => { const button = (event.target as HTMLElement).closest<HTMLElement>('[data-location]'); if (!button) return; if (observer) { observerLocationId = button.dataset.location!; render(); } else if (app.movePlayer(button.dataset.location!)) { selectedTarget = ''; visitSeed++; arrivingPlayer = true; render(); } else render(); });
  $('world-roster').addEventListener('click', (event) => { const button = (event.target as HTMLElement).closest<HTMLElement>('[data-character]'); if (!button) return; const locationId = button.dataset.location; if (locationId && !observer) { if (app.movePlayer(locationId)) { selectedTarget = ''; visitSeed++; arrivingPlayer = true; render(); } else render(); } else if (observer) { observerLocationId = locationId || ''; render(); } });
  const selectCharacter = (event: Event) => { const target = (event.target as HTMLElement).closest<HTMLElement>('[data-character]'); if (!target) return; inspectorShowingObject = false; selectedTarget = target.dataset.character!; render(); if (observer) renderObserverGraph(); };
  $('present-roster').addEventListener('click', selectCharacter);
  $('scene-svg').addEventListener('click', selectCharacter);
  $('scene-feed').addEventListener('click', selectCharacter);
  $('scene-feed').addEventListener('keydown', (event) => {
    if (!(event instanceof KeyboardEvent) || (event.key !== 'Enter' && event.key !== ' ')) return;
    const speaker = (event.target as HTMLElement).closest<HTMLElement>('.feed-speaker[data-character]');
    if (!speaker) return;
    event.preventDefault();
    speaker.click();
  });
  $('scene-svg').addEventListener('click', (event) => {
    const doorTarget = (event.target as HTMLElement).closest<HTMLElement>('[data-door]');
    if (doorTarget) {
      if (observer) observerLocationId = doorTarget.dataset.door!;
      else if (app.movePlayer(doorTarget.dataset.door!)) { selectedTarget = ''; visitSeed++; arrivingPlayer = true; }
      render();
      return;
    }
    const object = (event.target as HTMLElement).closest<HTMLElement>('[data-object]');
    if (!object) return;
    inspectorShowingObject = true;
    const currentLocation = world.locations.find((entry) => entry.id === getViewedLocationId())!;
    const definition = currentLocation.objects.find((entry, index) => (entry.id ?? String(index)) === object.dataset.object);
    selectedTarget = '';
    $('inspector-title').textContent = 'Object';
    $('inspector-content').innerHTML = `<strong>${escapeHtml(definition?.name ?? 'Object')}</strong><p class="muted">${escapeHtml(definition?.description ?? 'An object in the room.')}</p><p class="muted">State: ${escapeHtml(definition?.state ?? 'unknown')}</p>`;
  });
  $('scene-svg').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-character], [data-object], [data-door]');
    if (!target) return;
    event.preventDefault();
    target.click();
  });
  $('observer-world-map').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-observe-location]');
    if (!target) return;
    event.preventDefault();
    target.click();
  });
  const contextMenu = $('scene-context-menu');
  $('scene-svg').addEventListener('contextmenu', (event) => {
    if (observer) { event.preventDefault(); return; }
    event.preventDefault();
    const directTarget = (event.target as HTMLElement).closest<HTMLElement>('[data-character], [data-object], [data-door]');
    const target = directTarget ?? Array.from($('scene-svg').querySelectorAll<HTMLElement>('[data-door]')).find((doorNode) => {
      const rect = doorNode.getBoundingClientRect();
      return event.clientX >= rect.left - 10 && event.clientX <= rect.right + 10 && event.clientY >= rect.top - 10 && event.clientY <= rect.bottom + 10;
    });
    let actions: Array<{ label: string; action: string }>;
    let payload = '';
    if (target?.dataset.character) {
      payload = target.dataset.character;
      actions = payload === 'player'
        ? [{ label: 'Inspect yourself', action: 'inspect-player' }]
        : [{ label: 'Talk', action: 'talk' }, { label: 'Set Say target', action: 'target' }, { label: 'Give item…', action: 'give' }, { label: 'Make appointment…', action: 'appointment' }, { label: 'Examine', action: 'examine' }];
    } else if (target?.dataset.object) {
      payload = target.dataset.object;
      actions = [{ label: 'Examine', action: 'examine-object' }, { label: 'Use', action: 'use-object' }];
    } else if (target?.dataset.door) {
      payload = target.dataset.door;
      actions = [{ label: 'Go through', action: 'go-through' }, { label: 'Knock', action: 'knock' }];
    } else {
      actions = [{ label: 'Move here', action: 'move-here' }, { label: 'Do something here', action: 'do-here' }];
    }
    contextMenu.innerHTML = actions.map((item) => `<button type="button" role="menuitem" data-menu-action="${item.action}">${item.label}</button>`).join('');
    contextMenu.dataset.payload = payload;
    const bounds = $('scene-canvas-wrap').getBoundingClientRect();
    contextMenu.style.left = `${Math.max(0, Math.min(event.clientX - bounds.left, bounds.width - 190))}px`;
    contextMenu.style.top = `${Math.max(0, Math.min(event.clientY - bounds.top, bounds.height - actions.length * 36))}px`;
    contextMenu.classList.remove('hidden');
    contextMenu.querySelector<HTMLButtonElement>('button')?.focus();
  });
  contextMenu.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-menu-action]');
    if (!button) return;
    const action = button.dataset.menuAction!;
    const payload = contextMenu.dataset.payload ?? '';
    contextMenu.classList.add('hidden');
    if (action === 'talk' || action === 'target') {
      selectedTarget = payload; mode = 'say'; updateMode(); render();
      if (action === 'talk') { ($('chat-input') as HTMLInputElement).value = `Hello, ${labelFor(payload)}.`; $('chat-input').focus(); }
    } else if (action === 'appointment') {
      selectedTarget = payload; render(); showAppointmentForm(payload);
    } else if (action === 'give') {
      selectedTarget = payload; render();
      const inventory = app.trackers.getCharacter('player')!.inventory;
      const recipient = app.trackers.getCharacter(payload);
      const canTransfer = Boolean(recipient && recipient.locationId === app.getPlayerLocationId() && !recipient.inTransit);
      $('inspector-title').textContent = 'Give an item';
      $('inspector-content').innerHTML = `<p class="muted">Choose an item to give to ${escapeHtml(labelFor(payload))}.</p>${inventory.length ? inventory.map((item, index) => `<button class="btn btn-sm give-item-option" data-give-index="${index}" ${canTransfer ? '' : 'disabled'}>${escapeHtml(item.itemId)} ×${item.quantity}</button>`).join('') : '<p class="muted">Your inventory is empty.</p>'}${canTransfer ? '' : '<p class="muted">This person cannot receive an item in the current simulation state.</p>'}`;
      $('inspector-content').querySelectorAll<HTMLButtonElement>('[data-give-index]').forEach((option) => option.addEventListener('click', () => {
        const item = inventory[Number(option.dataset.giveIndex)];
        if (item) app.giveItem(payload, item.itemId, item.quantity);
        render();
      }));
    } else if (action === 'examine-object') {
      const object = world.locations.find((entry) => entry.id === getViewedLocationId())?.objects.find((entry, index) => (entry.id ?? String(index)) === payload);
      $('inspector-title').textContent = 'Object';
      $('inspector-content').innerHTML = `<strong>${escapeHtml(object?.name ?? 'Object')}</strong><p class="muted">${escapeHtml(object?.description ?? 'An object in the room.')}</p><p class="muted">State: ${escapeHtml(object?.state ?? 'unknown')}</p>`;
    } else if (action === 'examine') { selectedTarget = payload; render(); }
    else if (action === 'do-here') { app.recordContextAction('do_here', { description: 'look around' }); mode = 'do'; updateMode(); $('chat-input').focus(); renderDiagnostics(); }
    else if (action === 'use-object') { app.interactObject(payload, 'use'); render(); }
    else if (action === 'move-here') {
      const canvas = $('scene-canvas-wrap').getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - canvas.left) / canvas.width));
      const y = Math.max(0, Math.min(1, (event.clientY - canvas.top) / canvas.height));
      app.recordContextAction('move_within_room', { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) }); render();
    }
    else if (action === 'go-through' && app.movePlayer(payload)) { selectedTarget = ''; visitSeed++; arrivingPlayer = true; render(); }
    else if (action === 'knock') { app.recordContextAction('knock', { destinationId: payload }); render(); }
    else if (action === 'inspect-player') { selectedTarget = ''; render(); }
  });
  document.addEventListener('click', (event) => { if (!(event.target as HTMLElement).closest('#scene-context-menu')) contextMenu.classList.add('hidden'); });
  $('input-form').addEventListener('submit', (event) => {
    event.preventDefault(); const input = $('chat-input') as HTMLInputElement; const text = input.value.trim(); if (!text) return;
    app.quickSnapshot(); // pre-interaction snapshot for single-reply regeneration
    if (mode === 'say') {
      app.say(text, selectedTarget || undefined);
      if (!app.settings.noLlmMode && selectedTarget) requestLiveReply(text, selectedTarget);
    }
    else { app.recordContextAction('do_here', { description: text }); }
    input.value = ''; renderFeed();
    if (!$('diagnostics-panel').classList.contains('hidden')) renderDiagnostics();
  });
  document.querySelectorAll<HTMLButtonElement>('.quick-btn').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'end_conv') { app.performSelfAction('end_conversation'); selectedTarget = ''; }
    else if (action === 'wait') app.performSelfAction('wait');
    else if (action === 'eat' || action === 'sleep') app.performSelfAction(action);
    else if (action === 'change_outfit' || action === 'use_item') app.performSelfAction(action);
    render();
  }));
  $('btn-cards').addEventListener('click', () => { $('cards-modal').classList.remove('hidden'); renderCardLibrary(); });
  $('btn-close-cards').addEventListener('click', () => $('cards-modal').classList.add('hidden'));
  $('card-library-list').addEventListener('change', () => { activeCardId = ($('card-library-list') as HTMLSelectElement).value; renderCardLibrary(); });
  $('card-import-file').addEventListener('change', async () => {
    const file = ($('card-import-file') as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      let card: ImportedCharacterCard;
      if (/\.png$/i.test(file.name)) card = await importSillyTavernPng(new Uint8Array(await file.arrayBuffer()));
      else {
        const raw: unknown = JSON.parse(await file.text());
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Card JSON must contain an object.');
        card = importSillyTavernCard(raw as Record<string, unknown>);
      }
      activeCardId = `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      cardLibrary.push({ id: activeCardId, card });
      $('card-import-status').textContent = `${card.name} imported. Review warnings and fields, then save it to this browser's card library.`;
      renderCardLibrary();
    } catch (error) {
      $('card-import-status').textContent = error instanceof Error ? error.message : String(error);
    } finally { ($('card-import-file') as HTMLInputElement).value = ''; }
  });
  $('btn-new-card').addEventListener('click', () => {
    const id = `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const card: ImportedCharacterCard = { name: 'New character', description: '', personality: '', scenario: '', firstMes: '', mesExample: '', systemPrompt: '', postHistoryInstructions: '', tags: [], appearanceTags: [], homeLocationId: '', scheduleHints: '', lorebookEntries: [], warnings: [], userControlWarnings: [], originalCopy: {} };
    cardLibrary.push({ id, card }); activeCardId = id; renderCardLibrary();
    $('card-import-status').textContent = 'New card draft. Save it to keep it in the library.';
  });
  $('btn-save-card').addEventListener('click', () => {
    const entry = selectedLibraryCard();
    if (!entry) return;
    for (const control of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-card-field]')) {
      const key = control.dataset.cardField!;
      const value = control.value;
      if (key === 'tags' || key === 'appearanceTags') (entry.card as unknown as Record<string, unknown>)[key] = value.split(',').map((tag) => tag.trim()).filter(Boolean);
      else (entry.card as unknown as Record<string, unknown>)[key] = value;
    }
    saveCardLibrary(); renderCardLibrary(); $('card-import-status').textContent = `${entry.card.name} saved in this browser.`;
  });
  $('btn-magic-card').addEventListener('click', async () => {
    const entry = selectedLibraryCard();
    if (!entry || app.settings.noLlmMode || !app.settings.endpointUrl.trim() || !app.settings.model.trim()) {
      $('card-import-status').textContent = 'Configure a live endpoint and model in Settings before using Magic Wand review.';
      return;
    }
    const card = entry.card;
    const source: EditableCardFields = { name: card.name, description: card.description, personality: card.personality, scenario: card.scenario, firstMes: card.firstMes, mesExample: card.mesExample, systemPrompt: card.systemPrompt, postHistoryInstructions: card.postHistoryInstructions, tags: [...card.tags], appearanceTags: [...card.appearanceTags], homeLocationId: card.homeLocationId, scheduleHints: card.scheduleHints };
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 60_000);
    ($('btn-magic-card') as HTMLButtonElement).disabled = true;
    $('card-import-status').textContent = 'Requesting a review suggestion. Nothing will be applied until you accept it.';
    try {
      const prompt = `Review this character card for clarity, consistency, and concise roleplay usefulness. Return only a JSON object with changed editable fields from this list: name, description, personality, scenario, firstMes, mesExample, systemPrompt, postHistoryInstructions, tags, appearanceTags, homeLocationId, scheduleHints. Do not control or narrate the user's actions, feelings, or decisions. Do not invent facts. Preserve fields you do not change by omitting them. Card JSON:\n${JSON.stringify(source)}`;
      const response = await fetch(`${app.settings.endpointUrl.replace(/\/+$/, '')}/chat/completions`, { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', ...(sessionApiKey ? { Authorization: `Bearer ${sessionApiKey}` } : {}) }, body: JSON.stringify({ model: app.settings.model, messages: [{ role: 'user', content: prompt }] }) });
      if (!response.ok) throw new Error(`Endpoint returned HTTP ${response.status}.`);
      const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
      const rawText = payload.choices?.[0]?.message?.content;
      if (typeof rawText !== 'string') throw new Error('Endpoint did not return text.');
      const jsonText = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      const parsed: unknown = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Suggestion must be a JSON object.');
      const allowed = new Set<keyof EditableCardFields>(['name', 'description', 'personality', 'scenario', 'firstMes', 'mesExample', 'systemPrompt', 'postHistoryInstructions', 'tags', 'appearanceTags', 'homeLocationId', 'scheduleHints']);
      const suggestion: Partial<EditableCardFields> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (!allowed.has(key as keyof EditableCardFields)) continue;
        if (key === 'tags' || key === 'appearanceTags') {
          if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) throw new Error(`Suggestion field "${key}" must be an array of text.`);
          (suggestion as Record<string, unknown>)[key] = value;
        } else {
          if (typeof value !== 'string') throw new Error(`Suggestion field "${key}" must be text.`);
          (suggestion as Record<string, unknown>)[key] = value;
        }
      }
      if (!Object.keys(suggestion).length) throw new Error('Endpoint returned no supported changed fields.');
      pendingCardSuggestion = suggestion;
      const changes = Object.entries(suggestion).map(([key, value]) => `<div class="card-diff-row"><strong>${escapeHtml(key)}</strong><del>${escapeHtml(String(source[key as keyof EditableCardFields]))}</del><ins>${escapeHtml(Array.isArray(value) ? value.join(', ') : String(value))}</ins></div>`).join('');
      $('card-magic-preview').innerHTML = `<strong>Review suggested edits</strong>${changes}`;
      $('card-magic-preview').classList.remove('hidden');
      $('btn-accept-magic').classList.remove('hidden'); $('btn-reject-magic').classList.remove('hidden');
      $('card-import-status').textContent = 'Suggestion ready. Review each change, then accept or discard it.';
    } catch (error) {
      $('card-import-status').textContent = `Magic Wand review failed: ${error instanceof Error ? error.message : String(error)}`;
    } finally { window.clearTimeout(timeout); ($('btn-magic-card') as HTMLButtonElement).disabled = false; }
  });
  $('btn-reject-magic').addEventListener('click', () => {
    pendingCardSuggestion = null; $('card-magic-preview').classList.add('hidden'); $('btn-accept-magic').classList.add('hidden'); $('btn-reject-magic').classList.add('hidden'); $('card-import-status').textContent = 'Suggestion discarded; card was not changed.';
  });
  $('btn-accept-magic').addEventListener('click', () => {
    const entry = selectedLibraryCard();
    if (!entry || !pendingCardSuggestion) return;
    Object.assign(entry.card, pendingCardSuggestion);
    pendingCardSuggestion = null;
    saveCardLibrary(); renderCardLibrary(); $('btn-accept-magic').classList.add('hidden'); $('btn-reject-magic').classList.add('hidden'); $('card-import-status').textContent = 'Suggested changes accepted and saved.';
  });
  $('btn-settings').addEventListener('click', () => {
    ($('set-llm-mode') as HTMLSelectElement).value = app.settings.noLlmMode ? 'no_llm' : 'live';
    ($('set-endpoint') as HTMLInputElement).value = app.settings.endpointUrl;
    ($('set-model') as HTMLInputElement).value = app.settings.model;
    $('secure-key-controls').classList.toggle('hidden', !window.rpgDesktop);
    if (window.rpgDesktop) {
      void window.rpgDesktop.secureStorageAvailable().then((available) => { $('secure-key-status').textContent = available ? 'OS-backed secure storage is available.' : 'OS-backed secure storage is unavailable.'; });
    }
    $('settings-modal').classList.remove('hidden');
  });
  $('btn-secure-api-key').addEventListener('click', () => {
    if (!window.rpgDesktop) return;
    const value = ($('set-apikey') as HTMLInputElement).value;
    void window.rpgDesktop.setApiKey(value).then(() => {
      sessionApiKey = value;
      ($('set-apikey') as HTMLInputElement).value = '';
      $('secure-key-status').textContent = value ? 'API key encrypted and stored by the operating system.' : 'Stored API key removed.';
    }).catch((error: unknown) => { $('secure-key-status').textContent = error instanceof Error ? error.message : String(error); });
  });
  $('btn-close-settings').addEventListener('click', () => $('settings-modal').classList.add('hidden'));
  $('btn-save-settings').addEventListener('click', () => {
    app.settings.noLlmMode = ($('set-llm-mode') as HTMLSelectElement).value === 'no_llm';
    app.settings.endpointUrl = ($('set-endpoint') as HTMLInputElement).value.trim();
    app.settings.model = ($('set-model') as HTMLInputElement).value.trim();
    sessionApiKey = ($('set-apikey') as HTMLInputElement).value;
    ($('set-apikey') as HTMLInputElement).value = '';
    $('settings-modal').classList.add('hidden'); render();
  });
  document.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    const inModalInput = target instanceof HTMLInputElement || target instanceof HTMLButtonElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
    const inWorldBuilder = worldBuilderOpen && (target.closest('#world-builder-modal') !== null);
    const inCardsModal = target.closest('#cards-modal') !== null;
    if (event.code === 'Space' && !inModalInput && !inWorldBuilder && !inCardsModal) { event.preventDefault(); app.setPaused(!app.clock.isPaused()); render(); }
    if (event.key === 'Tab' && event.target === document.body) { event.preventDefault(); mode = mode === 'say' ? 'do' : 'say'; updateMode(); }
    if (event.key === 'Escape') { $('settings-modal').classList.add('hidden'); $('cards-modal').classList.add('hidden'); contextMenu.classList.add('hidden'); if (worldBuilderOpen) closeWorldBuilder(); }
  });
  bindWorldBuilderEvents();
}

async function start(): Promise<void> {
  try {
    const bridge = window.rpgDesktop;
    let worldData: unknown;
    let scheduleRecords: Array<{ content: string }> = [];
    if (bridge) {
      worldData = await bridge.getWorld();
      scheduleRecords = await bridge.getSchedules();
      // Loaded after controller creation below so the bridge remains read/write only for the user's simulation data.
      if (await bridge.secureStorageAvailable()) sessionApiKey = await bridge.getApiKey();
    } else {
      const response = await fetch('/api/world');
      if (!response.ok) throw new Error(`Could not load starter world (${response.status})`);
      worldData = await response.json();
      const scheduleResponse = await fetch('/api/schedules');
      if (scheduleResponse.ok) scheduleRecords = await scheduleResponse.json() as Array<{ content: string }>;
    }
    world = parseWorldPackage(worldData);
    if (scheduleRecords.length) {
      dailySchedules = new Map(scheduleRecords.map((record) => {
        const schedule = parseScheduleYaml(record.content);
        return [schedule.characterId ?? '', schedule] as const;
      }).filter(([id]) => Boolean(id)));
    }
    app = new PlayableAppController(world, { noLlmMode: true, endpointUrl: '/llm-proxy/v1', model: 'gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf' });
    for (const schedule of dailySchedules.values()) app.setDailySchedule(schedule);
    if (bridge) app.appointments.push(...(await bridge.getAppointments()));
    bindEvents(); updateMode(); render();
    window.setInterval(() => {
      if (app.clock.isPaused()) return;
      app.advanceSimulation(1);

      // Queue bounded catch-up work for lagging scenes so the frontier can resume.
      const playerLocationId = app.getPlayerLocationId();
      for (const location of world.locations) {
        if (location.id === playerLocationId || pendingCatchUps.has(location.id)) continue;
        const state = app.localClocks.getState(location.id, playerLocationId);
        if (state.lagStatus !== 'soft_lag' && state.lagStatus !== 'critical_lag') continue;
        const id = `catchup-${location.id}-${Date.now()}`;
        pendingCatchUps.add(location.id);
        promptScheduler.enqueue({
          id,
          generationId: id,
          endpointId: app.settings.endpointUrl,
          priority: state.lagStatus === 'critical_lag' ? 'catch_up' : 'background',
          enqueuedAtMs: Date.now()
        });
        promptJobs.set(id, async () => {
          try {
            app.localClocks.catchUp(location.id, state.lagMinutes);
          } finally {
            promptScheduler.complete(app.settings.endpointUrl);
            pendingCatchUps.delete(location.id);
            promptJobs.delete(id);
            pumpPromptQueue();
          }
        });
      }
      pumpPromptQueue();
      render();
    }, 1000);
  } catch (error) {
    $('scene-title').textContent = 'Unable to start the simulation';
    $('scene-desc').textContent = error instanceof Error ? error.message : 'Unexpected startup error';
  }
}

void start();
