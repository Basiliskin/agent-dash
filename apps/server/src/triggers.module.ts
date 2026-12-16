import type { Provider } from '@nestjs/common';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { ScheduleCatalog, TriggerLog, WebhookCatalog } from './application/ports.js';
import {
  DeleteTriggerHandler,
  MakeWebhookSecretHandler,
  SaveScheduleHandler,
  SaveWebhookHandler,
  TriggerChecks,
} from './application/trigger-commands.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileScheduleCatalog } from './infrastructure/file-schedule-catalog.js';
import { FileWebhookCatalog } from './infrastructure/file-webhook-catalog.js';
import { SqliteTriggerLog } from './infrastructure/sqlite/sqlite-trigger-log.js';

/**
 * Schedules' and webhooks' wiring, for BoardModule: their files, the log of their changes, and the commands the
 * Schedules page sends. `config`, `boardEnv` and `database` are BoardModule's tokens.
 */
export function triggerProviders(config: symbol, boardEnv: symbol, database: symbol): Provider[] {
  return [
    { provide: TriggerLog, useFactory: (db: DatabaseSync) => new SqliteTriggerLog(db), inject: [database] },
    {
      provide: ScheduleCatalog,
      useFactory: (c: ServerConfig) => new FileScheduleCatalog(c.schedulesDir, c.defaultRepoPath),
      inject: [config],
    },
    {
      provide: WebhookCatalog,
      useFactory: (c: ServerConfig, env: Record<string, string | undefined>) =>
        new FileWebhookCatalog(c.webhooksDir, c.defaultRepoPath, env, join(c.dataDir, 'webhook-secrets')),
      inject: [config, boardEnv],
    },
    TriggerChecks,
    SaveScheduleHandler,
    SaveWebhookHandler,
    DeleteTriggerHandler,
    MakeWebhookSecretHandler,
  ];
}
