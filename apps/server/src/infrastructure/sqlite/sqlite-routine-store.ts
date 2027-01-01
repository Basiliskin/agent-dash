import type { DatabaseSync } from 'node:sqlite';
import type { Briefing, BriefingId, BriefingMade, IsoTimestamp } from '@agent-board/events';
import { RoutineStore } from '../../application/routines/ports.js';
import type { BriefingStart, RoutineChange, RoutineRun } from '../../domain/routine-runs.js';
import { inTransaction } from './database.js';
import { jsonOrNull, optional, optionalJson, type Row } from './rows.js';

/**
 * Where each routine stands and the briefings made, with each change's events appended to the same log as card events
 * in the same transaction (ADR 0001). An event's stream is `routine:<name>`.
 */
export class SqliteRoutineStore extends RoutineStore {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  runs(): RoutineRun[] {
    const rows = this.db.prepare('SELECT routine, handled_at, making FROM routine_runs ORDER BY routine').all();
    return rows.map((row) => ({
      routine: String(row['routine']),
      handledAt: String(row['handled_at']),
      ...optionalJson<BriefingStart>('making', row['making']),
    }));
  }

  briefings(): Briefing[] {
    return this.db.prepare('SELECT body, read_at FROM briefings ORDER BY made_seq DESC').all().map(toBriefing);
  }

  briefing(id: BriefingId): Briefing | undefined {
    const row = this.db.prepare('SELECT body, read_at FROM briefings WHERE id = ?').get(id);
    return row === undefined ? undefined : toBriefing(row);
  }

  madeSince(routine: string, since: IsoTimestamp): BriefingMade[] {
    return this.db
      .prepare(`SELECT body FROM domain_events WHERE card_id = ? AND type = 'briefing.made' AND at >= ? ORDER BY seq`)
      .all(`routine:${routine}`, since)
      .map((row) => JSON.parse(String(row['body'])) as BriefingMade);
  }

  save({ run, briefings = [], events }: RoutineChange): void {
    inTransaction(this.db, () => {
      if (run !== undefined) this.saveRun(run);
      for (const briefing of briefings) this.saveBriefing(briefing);
      for (const event of events) {
        this.db
          .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
          .run(event.id, event.type, `routine:${event.routine}`, event.at, JSON.stringify(event));
      }
    });
  }

  private saveRun({ routine, handledAt, making }: RoutineRun): void {
    this.db
      .prepare(
        `INSERT INTO routine_runs (routine, handled_at, making) VALUES (?, ?, ?)
         ON CONFLICT(routine) DO UPDATE SET handled_at = excluded.handled_at, making = excluded.making`,
      )
      .run(routine, handledAt, jsonOrNull(making));
  }

  /** A briefing never changes once made, but for being read. */
  private saveBriefing({ readAt, ...body }: Briefing): void {
    this.db
      .prepare(
        `INSERT INTO briefings (id, routine, body, read_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET read_at = excluded.read_at`,
      )
      .run(body.id, body.routine, JSON.stringify(body), readAt ?? null);
  }
}

function toBriefing(row: Row): Briefing {
  return { ...(JSON.parse(String(row['body'])) as Briefing), ...optional('readAt', row['read_at']) };
}
