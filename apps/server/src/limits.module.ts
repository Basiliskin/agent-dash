import type { Provider } from '@nestjs/common';
import type { DatabaseSync } from 'node:sqlite';
import {
  GetLimitsHandler,
  LimitChanges,
  SaveAgentLimitsHandler,
  SaveDefaultLimitsHandler,
} from './application/limit-commands.js';
import { LimitDefaults, LimitedAgentCatalog, Limits } from './application/limits.js';
import { AgentCatalog, LimitStore } from './application/ports.js';
import type { ServerConfig } from './infrastructure/config.js';
import { SqliteLimitStore } from './infrastructure/sqlite/sqlite-limit-store.js';

/**
 * The limits' wiring, for BoardModule: the store, the server's own defaults, and the agents as tasks run them,
 * each agent's folder with the limits in force. `config` and `database` are BoardModule's tokens.
 */
export function limitProviders(config: symbol, database: symbol): Provider[] {
  return [
    { provide: AgentCatalog, useClass: LimitedAgentCatalog },
    { provide: LimitStore, useFactory: (db: DatabaseSync) => new SqliteLimitStore(db), inject: [database] },
    {
      provide: LimitDefaults,
      useFactory: (c: ServerConfig) => new LimitDefaults(c.maxTurns, c.timeLimitMinutes, c.cardCostLimitUsd),
      inject: [config],
    },
    Limits,
    LimitChanges,
    SaveDefaultLimitsHandler,
    SaveAgentLimitsHandler,
    GetLimitsHandler,
  ];
}
