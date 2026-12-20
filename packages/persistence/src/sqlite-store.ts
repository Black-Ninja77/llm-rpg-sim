import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import type { ClockState, PrngState, SimEvent } from '@rpg-sim/sim-core';
import type { CharacterTracker } from '@rpg-sim/content-schemas';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

export interface SaveSlotRecord {
  id: string;
  name: string;
  parentSlotId: string | null;
  createdAtIso: string;
  clockState: ClockState;
  prngState: PrngState;
  lastEventSeq: number;
}

export interface PromptLogEntry {
  id?: number;
  simMinutes: number;
  endpointId: string;
  model: string;
  prompt: string;
  response: string;
  createdAtMs: number;
}

/**
 * SQLite persistence layer using Node's built-in `node:sqlite` (zero native rebuilds on Windows).
 * Supports append-only event log, FTS5 retrieval, trackers, save slots, and separate prompt_logs.
 */
export class SqliteStore {
  private readonly db: DatabaseSyncType;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY,
        tx_id TEXT NOT NULL,
        sim_minutes REAL NOT NULL,
        type TEXT NOT NULL,
        location_id TEXT NOT NULL,
        participants_json TEXT NOT NULL,
        witnesses_json TEXT NOT NULL,
        visibility TEXT NOT NULL,
        importance TEXT NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
        summary,
        location_id,
        participants_text,
        content='events',
        content_rowid='seq'
      );

      CREATE TABLE IF NOT EXISTS trackers (
        character_id TEXT PRIMARY KEY,
        version INTEGER NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS schedules (
        character_id TEXT NOT NULL,
        day TEXT NOT NULL,
        data_json TEXT NOT NULL,
        PRIMARY KEY (character_id, day)
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        location_id TEXT NOT NULL,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS nameless_characters (
        id TEXT PRIMARY KEY,
        location_id TEXT NOT NULL,
        category TEXT NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS save_slots (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        parent_slot_id TEXT,
        created_at_iso TEXT NOT NULL,
        clock_json TEXT NOT NULL,
        prng_json TEXT NOT NULL,
        last_event_seq INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS prompt_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sim_minutes REAL NOT NULL,
        endpoint_id TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt TEXT NOT NULL,
        response TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
    `);
  }

  appendEvent(event: SimEvent): void {
    const participantsJson = JSON.stringify(event.participants);
    const witnessesJson = JSON.stringify(event.witnesses);
    const payloadJson = JSON.stringify(event.payload);
    this.db
      .prepare(
        `INSERT INTO events (
          seq, tx_id, sim_minutes, type, location_id,
          participants_json, witnesses_json, visibility, importance, summary, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        event.seq,
        event.txId,
        event.simMinutes,
        event.type,
        event.locationId,
        participantsJson,
        witnessesJson,
        event.visibility,
        event.importance,
        event.summary,
        payloadJson
      );
    this.db
      .prepare(
        `INSERT INTO events_fts (rowid, summary, location_id, participants_text)
         VALUES (?, ?, ?, ?)`
      )
      .run(event.seq, event.summary, event.locationId, event.participants.join(' '));
  }

  getAllEvents(): SimEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM events ORDER BY seq ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.rowToEvent(r));
  }

  searchEvents(
    query: string,
    options?: { witnessId?: string; locationId?: string; limit?: number }
  ): SimEvent[] {
    const limit = options?.limit ?? 20;
    const rows = this.db
      .prepare(
        `SELECT e.* FROM events_fts f
         JOIN events e ON e.seq = f.rowid
         WHERE events_fts MATCH ?
         ORDER BY e.seq DESC
         LIMIT ?`
      )
      .all(query, limit) as Array<Record<string, unknown>>;
    return rows
      .map((r) => this.rowToEvent(r))
      .filter((e) => {
        if (options?.locationId && e.locationId !== options.locationId) return false;
        if (
          options?.witnessId &&
          !e.witnesses.includes(options.witnessId) &&
          !e.participants.includes(options.witnessId)
        ) {
          return false;
        }
        return true;
      });
  }

  saveTracker(tracker: CharacterTracker): void {
    this.db
      .prepare(
        `INSERT INTO trackers (character_id, version, data_json)
         VALUES (?, ?, ?)
         ON CONFLICT(character_id) DO UPDATE SET
           version = excluded.version,
           data_json = excluded.data_json`
      )
      .run(tracker.characterId, tracker.version, JSON.stringify(tracker));
  }

  loadAllTrackers(): CharacterTracker[] {
    const rows = this.db
      .prepare(`SELECT data_json FROM trackers ORDER BY character_id ASC`)
      .all() as Array<{ data_json: string }>;
    return rows.map((r) => JSON.parse(r.data_json) as CharacterTracker);
  }

  saveAppointment(appointment: import('@rpg-sim/content-schemas').Appointment): void {
    this.db.prepare(`INSERT INTO appointments (id, date, time, location_id, status, data_json) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET date=excluded.date,time=excluded.time,location_id=excluded.location_id,status=excluded.status,data_json=excluded.data_json`)
      .run(appointment.id, appointment.date, appointment.time, appointment.locationId, appointment.status, JSON.stringify(appointment));
  }

  loadAppointments(): import('@rpg-sim/content-schemas').Appointment[] {
    const rows = this.db.prepare('SELECT data_json FROM appointments ORDER BY date, time, id').all() as Array<{ data_json: string }>;
    return rows.map((row) => JSON.parse(row.data_json) as import('@rpg-sim/content-schemas').Appointment);
  }

  saveSlot(slot: SaveSlotRecord): void {
    this.db
      .prepare(
        `INSERT INTO save_slots (id, name, parent_slot_id, created_at_iso, clock_json, prng_json, last_event_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           parent_slot_id = excluded.parent_slot_id,
           created_at_iso = excluded.created_at_iso,
           clock_json = excluded.clock_json,
           prng_json = excluded.prng_json,
           last_event_seq = excluded.last_event_seq`
      )
      .run(
        slot.id,
        slot.name,
        slot.parentSlotId,
        slot.createdAtIso,
        JSON.stringify(slot.clockState),
        JSON.stringify(slot.prngState),
        slot.lastEventSeq
      );
  }

  loadSlot(id: string): SaveSlotRecord | undefined {
    const r = this.db
      .prepare(`SELECT * FROM save_slots WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    return {
      id: String(r['id']),
      name: String(r['name']),
      parentSlotId: r['parent_slot_id'] ? String(r['parent_slot_id']) : null,
      createdAtIso: String(r['created_at_iso']),
      clockState: JSON.parse(String(r['clock_json'])) as ClockState,
      prngState: JSON.parse(String(r['prng_json'])) as PrngState,
      lastEventSeq: Number(r['last_event_seq'])
    };
  }

  logPrompt(entry: PromptLogEntry): void {
    this.db
      .prepare(
        `INSERT INTO prompt_logs (sim_minutes, endpoint_id, model, prompt, response, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.simMinutes,
        entry.endpointId,
        entry.model,
        entry.prompt,
        entry.response,
        entry.createdAtMs
      );
  }

  prunePromptLogs(olderThanMs: number): number {
    const res = this.db
      .prepare(`DELETE FROM prompt_logs WHERE created_at_ms < ?`)
      .run(olderThanMs);
    return Number(res.changes);
  }

  close(): void {
    this.db.close();
  }

  private rowToEvent(r: Record<string, unknown>): SimEvent {
    return {
      seq: Number(r['seq']),
      txId: String(r['tx_id']),
      simMinutes: Number(r['sim_minutes']),
      type: String(r['type']),
      locationId: String(r['location_id']),
      participants: JSON.parse(String(r['participants_json'])) as string[],
      witnesses: JSON.parse(String(r['witnesses_json'])) as string[],
      visibility: String(r['visibility']) as SimEvent['visibility'],
      importance: String(r['importance']) as SimEvent['importance'],
      summary: String(r['summary']),
      payload: JSON.parse(String(r['payload_json'])) as Record<string, unknown>
    };
  }
}
