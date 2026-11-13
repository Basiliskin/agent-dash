import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import type { DatabaseSync } from 'node:sqlite';
import { CardAccess } from './application/card-access.js';
import { GetBoardHandler, GetCardHandler } from './application/card-queries.js';
import { CreateCardHandler } from './application/create-card.js';
import { MoveCardToReadyHandler } from './application/move-card-to-ready.js';
import {
  AgentCatalog,
  CardStore,
  Clock,
  IdGenerator,
  LiveFeed,
  SessionLog,
  TaskRunner,
  Workspaces,
} from './application/ports.js';
import { TaskLauncher } from './application/task-launcher.js';
import { TaskSession } from './application/task-session.js';
import { ClaudeCliRunner } from './infrastructure/claude/claude-cli-runner.js';
import { loadConfig, type ServerConfig } from './infrastructure/config.js';
import { FileAgentCatalog } from './infrastructure/file-agent-catalog.js';
import { GitWorkspaces } from './infrastructure/git-workspaces.js';
import { InMemoryLiveFeed } from './infrastructure/in-memory-live-feed.js';
import { openDatabase } from './infrastructure/sqlite/database.js';
import { SqliteCardStore } from './infrastructure/sqlite/sqlite-card-store.js';
import { SqliteSessionLog } from './infrastructure/sqlite/sqlite-session-log.js';
import { RandomIds, SystemClock } from './infrastructure/system.js';
import { CardsController, DEFAULT_REPO_PATH } from './interface/http/cards.controller.js';

export const CONFIG = Symbol('CONFIG');
const DATABASE = Symbol('DATABASE');

/** Wires the board's ports to their adapters. Configuration comes from the environment at boot. */
@Module({
  imports: [CqrsModule],
  controllers: [CardsController],
  providers: [
    { provide: CONFIG, useFactory: (): ServerConfig => loadConfig(process.env) },
    { provide: DATABASE, useFactory: (c: ServerConfig) => openDatabase(c.databasePath), inject: [CONFIG] },
    { provide: DEFAULT_REPO_PATH, useFactory: (c: ServerConfig) => c.defaultRepoPath, inject: [CONFIG] },
    { provide: CardStore, useFactory: (db: DatabaseSync) => new SqliteCardStore(db), inject: [DATABASE] },
    { provide: SessionLog, useFactory: (db: DatabaseSync) => new SqliteSessionLog(db), inject: [DATABASE] },
    { provide: Clock, useClass: SystemClock },
    { provide: IdGenerator, useClass: RandomIds },
    { provide: LiveFeed, useClass: InMemoryLiveFeed },
    { provide: Workspaces, useClass: GitWorkspaces },
    { provide: FileAgentCatalog, useFactory: (c: ServerConfig) => new FileAgentCatalog(c.agentsDir), inject: [CONFIG] },
    { provide: AgentCatalog, useExisting: FileAgentCatalog },
    {
      provide: TaskRunner,
      useFactory: (c: ServerConfig, agents: FileAgentCatalog) =>
        new ClaudeCliRunner({ claudeBin: c.claudeBin, dataDir: c.dataDir, agents }),
      inject: [CONFIG, FileAgentCatalog],
    },
    CardAccess,
    TaskSession,
    TaskLauncher,
    CreateCardHandler,
    MoveCardToReadyHandler,
    GetBoardHandler,
    GetCardHandler,
  ],
  exports: [CONFIG],
})
export class BoardModule {}
