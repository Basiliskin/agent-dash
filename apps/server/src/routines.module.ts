import type { Provider } from '@nestjs/common';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  ReadAllBriefingsHandler,
  ReadBriefingHandler,
  RunRoutineHandler,
} from './application/routines/briefing-commands.js';
import { BriefingAgent, GitHubLogin, RoutineCatalog, RoutineStore } from './application/routines/ports.js';
import { GetBriefingHandler, GetRoutinesHandler } from './application/routines/routine-queries.js';
import { RoutineRecords, RoutineRunner } from './application/routines/routine-runner.js';
import { RoutineSources } from './application/routines/routine-sources.js';
import { ClaudeBriefingAgent } from './infrastructure/claude/claude-briefing-agent.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileRoutineCatalog } from './infrastructure/routines/file-routine-catalog.js';
import { GhLogin } from './infrastructure/routines/gh-login.js';
import { secretVariables } from './infrastructure/secret-variables.js';
import { SqliteRoutineStore } from './infrastructure/sqlite/sqlite-routine-store.js';

/** A briefing's session ends after this many turns or minutes, whatever its cost limit. */
const BRIEFING = { maxTurns: 60, timeoutMs: 15 * 60_000 };

/** Routines and their briefings, for BoardModule. `config` and `database` are BoardModule's tokens. */
export function routineProviders(config: symbol, database: symbol): Provider[] {
  return [
    {
      provide: RoutineCatalog,
      useFactory: (c: ServerConfig) => new FileRoutineCatalog(c.routinesDir),
      inject: [config],
    },
    { provide: RoutineStore, useFactory: (db: DatabaseSync) => new SqliteRoutineStore(db), inject: [database] },
    { provide: GitHubLogin, useFactory: (c: ServerConfig) => new GhLogin(c.ghBin), inject: [config] },
    {
      provide: BriefingAgent,
      useFactory: (c: ServerConfig) =>
        new ClaudeBriefingAgent({
          claudeBin: c.claudeBin,
          ghBin: c.ghBin,
          dir: join(c.dataDir, 'briefings'),
          secrets: secretVariables(c),
          ...BRIEFING,
        }),
      inject: [config],
    },
    RoutineRecords,
    RoutineSources,
    RoutineRunner,
    RunRoutineHandler,
    ReadBriefingHandler,
    ReadAllBriefingsHandler,
    GetRoutinesHandler,
    GetBriefingHandler,
  ];
}
