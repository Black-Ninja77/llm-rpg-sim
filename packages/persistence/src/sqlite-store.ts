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
  /** Full serialized world state; absent in slots created by older builds. */
  stateJson?: string;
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
  private needsBackfill = false;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
    this.migrate();
  }

  private tableExists(name: string): boolean {
    return Boolean(
      this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
    );
  }

  private migrate(): void {
    const hadSearchTables = this.tableExists('events_fts') && this.tableExists('event_acl');
    const hadEvents = this.tableExists('events');
    this.needsBackfill = hadEvents && !hadSearchTables;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY,
        tx_id TEXT NOT NULL,
        sim_minutes REAL NOT NULL,
        type TEXT NOT NULL,
        location_id TEXT NOT NULL,
        participants_json TEXT NOT NULL,
        witnesses_json TEXT NOT NULL,
        participants_text TEXT NOT NULL DEFAULT '',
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

      CREATE TABLE IF NOT EXISTS event_acl (
        event_seq INTEGER NOT NULL,
        character_id TEXT NOT NULL,
        role TEXT NOT NULL,
        PRIMARY KEY (event_seq, character_id, role)
      );

      CREATE INDEX IF NOT EXISTS event_acl_character_idx ON event_acl(character_id, event_seq);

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
        last_event_seq INTEGER NOT NULL,
        state_json TEXT
      );

      CREATE TABLE IF NOT EXISTS relationship_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        source_event_seq INTEGER NOT NULL,
        sim_minutes REAL NOT NULL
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

    this.ensureLegacyEventColumns();
    this.backfillEventSearchMetadata();
  }

  /** Adds columns introduced after the initial schema to older databases. */
  private ensureLegacyEventColumns(): void {
    const eventColumns = this.db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
    if (!eventColumns.some((c) => c.name === 'participants_text')) {
      this.db.exec("ALTER TABLE events ADD COLUMN participants_text TEXT NOT NULL DEFAULT ''");
    }
    const slotColumns = this.db.prepare('PRAGMA table_info(save_slots)').all() as Array<{ name: string }>;
    if (!slotColumns.some((c) => c.name === 'state_json')) {
      this.db.exec('ALTER TABLE save_slots ADD COLUMN state_json TEXT');
    }
  }

  /** One-time backfill of search metadata for databases created before the ACL/FTS tables. */
  private backfillEventSearchMetadata(): void {
    if (!this.needsBackfill) return;

    const rows = this.db
      .prepare('SELECT seq, location_id, summary, participants_json, witnesses_json FROM events')
      .all() as Array<{
      seq: number;
      location_id: string;
      summary: string;
      participants_json: string;
      witnesses_json: string;
    }>;

    const update = this.db.prepare('UPDATE events SET participants_text = ? WHERE seq = ?');
    const insertFts = this.db.prepare(
      'INSERT OR IGNORE INTO events_fts (rowid, summary, location_id, participants_text) VALUES (?, ?, ?, ?)'
    );
    const insertAcl = this.db.prepare(
      'INSERT OR IGNORE INTO event_acl (event_seq, character_id, role) VALUES (?, ?, ?)'
    );
    this.db.exec('BEGIN');
    try {
      for (const row of rows) {
        const participants = JSON.parse(row.participants_json) as string[];
        const witnesses = JSON.parse(row.witnesses_json) as string[];
        const participantsText = participants.join(' ');
        update.run(participantsText, row.seq);
        insertFts.run(row.seq, row.summary, row.location_id, participantsText);
        for (const characterId of participants) insertAcl.run(row.seq, characterId, 'participant');
        for (const characterId of witnesses) insertAcl.run(row.seq, characterId, 'witness');
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  appendEvent(event: SimEvent): void {
    const participantsJson = JSON.stringify(event.participants);
    const witnessesJson = JSON.stringify(event.witnesses);
    const payloadJson = JSON.stringify(event.payload);
    const participantsText = event.participants.join(' ');

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO events (
            seq, tx_id, sim_minutes, type, location_id,
            participants_json, witnesses_json, participants_text,
            visibility, importance, summary, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          event.seq,
          event.txId,
          event.simMinutes,
          event.type,
          event.locationId,
          participantsJson,
          witnessesJson,
          participantsText,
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
        .run(event.seq, event.summary, event.locationId, participantsText);

      const insertAcl = this.db.prepare(
        'INSERT OR IGNORE INTO event_acl (event_seq, character_id, role) VALUES (?, ?, ?)'
      );
      for (const characterId of event.participants) insertAcl.run(event.seq, characterId, 'participant');
      for (const characterId of event.witnesses) insertAcl.run(event.seq, characterId, 'witness');
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getAllEvents(): SimEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM events ORDER BY seq ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.rowToEvent(r));
  }

  searchEvents(
    query: string,
    options?: { witnessId?: string; personId?: string; locationId?: string; limit?: number }
  ): SimEvent[] {
    const limit = options?.limit ?? 20;
    const clauses = ['events_fts MATCH ?'];
    const params: Array<string | number> = [query];

    // All filters run in SQL before LIMIT so recent non-matching rows cannot
    // hide older witnessed/person/location matches from retrieval.
    if (options?.witnessId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM event_acl a
                 WHERE a.event_seq = e.seq AND a.character_id = ?
                   AND a.role IN ('witness', 'participant'))`
      );
      params.push(options.witnessId);
    }
    if (options?.personId) {
      clauses.push(
        `EXISTS (SELECT 1 FROM event_acl a
                 WHERE a.event_seq = e.seq AND a.character_id = ? AND a.role = 'participant')`
      );
      params.push(options.personId);
    }
    if (options?.locationId) {
      clauses.push('e.location_id = ?');
      params.push(options.locationId);
    }
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT e.* FROM events_fts f
         JOIN events e ON e.seq = f.rowid
         WHERE ${clauses.join(' AND ')}
         ORDER BY e.seq DESC
         LIMIT ?`
      )
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.rowToEvent(r));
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
        `INSERT INTO save_slots (id, name, parent_slot_id, created_at_iso, clock_json, prng_json, last_event_seq, state_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           parent_slot_id = excluded.parent_slot_id,
           created_at_iso = excluded.created_at_iso,
           clock_json = excluded.clock_json,
           prng_json = excluded.prng_json,
           last_event_seq = excluded.last_event_seq,
           state_json = excluded.state_json`
      )
      .run(
        slot.id,
        slot.name,
        slot.parentSlotId,
        slot.createdAtIso,
        JSON.stringify(slot.clockState),
        JSON.stringify(slot.prngState),
        slot.lastEventSeq,
        slot.stateJson ?? null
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
      lastEventSeq: Number(r['last_event_seq']),
      stateJson: r['state_json'] ? String(r['state_json']) : undefined
    };
  }

  saveRelationshipHistory(record: {
    characterId: string;
    targetId: string;
    summary: string;
    sourceEventSeq: number;
    simMinutes: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO relationship_history
         (character_id, target_id, summary, source_event_seq, sim_minutes)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(record.characterId, record.targetId, record.summary, record.sourceEventSeq, record.simMinutes);
  }

  loadRelationshipHistory(): Array<{
    characterId: string;
    targetId: string;
    summary: string;
    sourceEventSeq: number;
    simMinutes: number;
  }> {
    const rows = this.db
      .prepare('SELECT * FROM relationship_history ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      characterId: String(r['character_id']),
      targetId: String(r['target_id']),
      summary: String(r['summary']),
      sourceEventSeq: Number(r['source_event_seq']),
      simMinutes: Number(r['sim_minutes'])
    }));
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
