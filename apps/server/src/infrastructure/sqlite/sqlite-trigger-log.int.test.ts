import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from './database.js';
import { SqliteTriggerLog } from './sqlite-trigger-log.js';

describe(SqliteTriggerLog.name, () => {
  it('appends each schedule and webhook event to the event log, streamed by its kind and name', () => {
    const db = openDatabase(join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db'));
    const log = new SqliteTriggerLog(db);
    const base = { at: '2026-11-15T09:00:00.000Z', name: 'nightly', actor: { kind: 'user' as const } };
    log.append({ ...base, id: 'e1', type: 'schedule.deleted' });
    log.append({ ...base, id: 'e2', type: 'webhook.secret_made' });
    const rows = db.prepare('SELECT id, type, card_id, body FROM domain_events ORDER BY id').all();
    expect(rows.map((r) => [r['id'], r['type'], r['card_id']])).toEqual([
      ['e1', 'schedule.deleted', 'schedule:nightly'],
      ['e2', 'webhook.secret_made', 'webhook:nightly'],
    ]);
    expect(JSON.parse(String(rows[0]?.['body']))).toEqual({ ...base, id: 'e1', type: 'schedule.deleted' });
  });

  it('appends backups and restores to the stream of the board itself', () => {
    const db = openDatabase(join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db'));
    const picks = { settings: true, projects: false, schedules: false, webhooks: false, secrets: false };
    new SqliteTriggerLog(db).append({ id: 'b1', type: 'board.backed_up', at: 'now', actor: { kind: 'user' }, picks });
    const rows = db.prepare('SELECT type, card_id FROM domain_events').all();
    expect(rows.map((r) => [r['type'], r['card_id']])).toEqual([['board.backed_up', 'board']]);
  });
});
