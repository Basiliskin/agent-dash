import type { DatabaseSync } from 'node:sqlite';
import type { AgentLimitValues, DefaultLimitValues } from '@agent-board/events';
import { LimitStore } from '../../application/ports.js';
import type { LimitsChange, SavedLimits } from '../../domain/limits.js';
import { inTransaction } from './database.js';

const DEFAULT_SCOPE = 'default';
const AGENT_SCOPE = 'agent:';

/**
 * The limits the user set, one row per scope, with each change's event appended to the same log as card events in
 * the same transaction (ADR 0001). The event's stream is `limits`, or `limits:<agent>` for one agent's limits.
 */
export class SqliteLimitStore extends LimitStore {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  saved(): SavedLimits {
    const rows = this.db.prepare('SELECT scope, body FROM limit_settings').all();
    let defaults: DefaultLimitValues = {};
    const agents: Record<string, AgentLimitValues> = {};
    for (const row of rows) {
      const scope = String(row['scope']);
      const values = JSON.parse(String(row['body'])) as DefaultLimitValues;
      if (scope === DEFAULT_SCOPE) defaults = values;
      else agents[scope.slice(AGENT_SCOPE.length)] = values;
    }
    return { defaults, agents };
  }

  save(change: LimitsChange): void {
    const { agent, values, event } = change;
    const scope = agent === undefined ? DEFAULT_SCOPE : `${AGENT_SCOPE}${agent}`;
    const stream = agent === undefined ? 'limits' : `limits:${agent}`;
    inTransaction(this.db, () => {
      this.db
        .prepare(
          'INSERT INTO limit_settings (scope, body) VALUES (?, ?) ON CONFLICT(scope) DO UPDATE SET body = excluded.body',
        )
        .run(scope, JSON.stringify(values));
      this.db
        .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
        .run(event.id, event.type, stream, event.at, JSON.stringify(event));
    });
  }
}
