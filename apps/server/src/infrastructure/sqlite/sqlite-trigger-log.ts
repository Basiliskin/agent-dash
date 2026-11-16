import type { DatabaseSync } from 'node:sqlite';
import type { AgentEvent, TriggerEvent } from '@agent-board/events';
import { TriggerLog } from '../../application/ports.js';

/**
 * Appends schedule, webhook and agent events to the same log as card and project events. Their state is the file
 * itself, so the stream is `schedule:<name>`, `webhook:<name>` or `agent:<name>`.
 */
export class SqliteTriggerLog extends TriggerLog {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  append(event: TriggerEvent | AgentEvent): void {
    const stream = `${event.type.split('.')[0] ?? ''}:${event.name}`;
    this.db
      .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
      .run(event.id, event.type, stream, event.at, JSON.stringify(event));
  }
}
