import type { Provider } from '@nestjs/common';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  ReadAllBriefingsHandler,
  ReadBriefingHandler,
  RunRoutineHandler,
} from './application/routines/briefing-commands.js';
import { BriefingMaker } from './application/routines/briefing-maker.js';
import {
  BriefingAgent,
  GitHubLogin,
  RoutineCatalog,
  RoutineStore,
  RoutineWriterSession,
} from './application/routines/ports.js';
import { GetBriefingHandler, GetRoutinesHandler } from './application/routines/routine-queries.js';
import { GetRoutineTrialHandler, RoutineTrials } from './application/routines/routine-trials.js';
import {
  AskRoutineWriterHandler,
  DeleteRoutineHandler,
  RoutineWriterTurn,
  SaveRoutineHandler,
  TryRoutineHandler,
} from './application/routines/routine-writer-commands.js';
import { RoutineRecords } from './application/routines/routine-records.js';
import { RoutineRunner } from './application/routines/routine-runner.js';
import { RoutineSources } from './application/routines/routine-sources.js';
import { ClaudeBriefingAgent } from './infrastructure/claude/claude-briefing-agent.js';
import { ClaudeRoutineWriter } from './infrastructure/claude/claude-routine-writer.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileRoutineCatalog } from './infrastructure/routines/file-routine-catalog.js';
import { GhLogin } from './infrastructure/routines/gh-login.js';
import { secretVariables } from './infrastructure/secret-variables.js';
import { SqliteRoutineStore } from './infrastructure/sqlite/sqlite-routine-store.js';

/** A briefing's session ends after this many turns or minutes, whatever its cost limit. */
const BRIEFING = { maxTurns: 60, timeoutMs: 15 * 60_000 };

/** The routine writer answers in one turn, with sonnet unless its agent.json names another, for at most 3 minutes. */
const WRITER = { model: 'sonnet', timeoutMs: 3 * 60_000 };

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
    {
      provide: RoutineWriterSession,
      useFactory: (c: ServerConfig) =>
        new ClaudeRoutineWriter({
          claudeBin: c.claudeBin,
          dataDir: c.dataDir,
          secrets: secretVariables(c),
          ...WRITER,
        }),
      inject: [config],
    },
    RoutineRecords,
    BriefingMaker,
    RoutineTrials,
    GetRoutineTrialHandler,
    RoutineSources,
    RoutineRunner,
    RunRoutineHandler,
    SaveRoutineHandler,
    DeleteRoutineHandler,
    TryRoutineHandler,
    RoutineWriterTurn,
    AskRoutineWriterHandler,
    ReadBriefingHandler,
    ReadAllBriefingsHandler,
    GetRoutinesHandler,
    GetBriefingHandler,
  ];
}
