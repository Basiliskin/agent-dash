import type { DatabaseSync } from 'node:sqlite';
import type { AgentEvent, BackupEvent, TemplateEvent, TriggerEvent } from '@agent-board/events';
import { TriggerLog } from '../../application/ports.js';

/**
 * Appends schedule, webhook, agent and template events to the same log as card and project events. Their state is the file
 * itself, so the stream is `schedule:<name>`, `webhook:<name>`, `agent:<name>` or `template:<name>`. Backups and
 * restores have no state of their own; their stream is `board`.
 */
export class SqliteTriggerLog extends TriggerLog {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  append(event: TriggerEvent | AgentEvent | TemplateEvent | BackupEvent): void {
    const stream = 'name' in event ? `${event.type.split('.')[0] ?? ''}:${event.name}` : 'board';
    this.db
      .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
      .run(event.id, event.type, stream, event.at, JSON.stringify(event));
  }
}
