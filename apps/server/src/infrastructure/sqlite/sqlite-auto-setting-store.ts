import type { DatabaseSync } from 'node:sqlite';
import type { AutoSettingSaved } from '@agent-board/events';
import { AutoSettingStore } from '../../application/auto/ports.js';
import { inTransaction } from './database.js';

const KEY = 'auto';

/**
 * The Auto switch in `board_settings`, on while no row says otherwise, with each change's event appended to the
 * same log as card events in the same transaction (ADR 0001). The event's stream is `settings`.
 */
export class SqliteAutoSettingStore extends AutoSettingStore {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  on(): boolean {
    const row = this.db.prepare('SELECT body FROM board_settings WHERE key = ?').get(KEY);
    return row === undefined || JSON.parse(String(row['body'])) !== false;
  }

  save(event: AutoSettingSaved): void {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          'INSERT INTO board_settings (key, body) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET body = excluded.body',
        )
        .run(KEY, JSON.stringify(event.to));
      this.db
        .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
        .run(event.id, event.type, 'settings', event.at, JSON.stringify(event));
    });
  }
}
