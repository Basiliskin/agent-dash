import { AnswerQuestionsHandler } from './application/answer-questions.js';
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { CardAccess } from './application/card-access.js';
import { CardCost, Catalogs, ChainPolicy } from './application/chain-policy.js';
import { Limits } from './application/limits.js';
import { limitProviders } from './limits.module.js';
import { autoProviders } from './auto.module.js';
import { AutoController } from './interface/http/auto.controller.js';
import { agentProviders } from './agents.module.js';
import { helpProviders } from './help.module.js';
import { HelpController } from './interface/http/help.controller.js';
import { StatsController } from './interface/http/stats.controller.js';
import { LimitsController } from './interface/http/limits.controller.js';
import { WorkPlaces } from './application/work-places.js';
import { archiveProviders } from './archive.module.js';
import { sessionProviders } from './sessions.module.js';
import { toolchainProviders } from './toolchains.module.js';
import { GetBoardHandler, GetCardHandler, GetCardTraceHandler } from './application/card-queries.js';
import { ListCardFilesHandler, ReadCardFileHandler } from './application/card-files.js';
import { KillTaskHandler, PauseTaskHandler, ResumeTaskHandler } from './application/control-task.js';
import { CreateCardHandler } from './application/create-card.js';
import { MoveCardToReadyHandler } from './application/move-card-to-ready.js';
import { reviewProviders } from './review.module.js';
import {
  AgentFiles,
  AgentInstructions,
  WorkFolders,
  AttachmentFiles,
  CardStore,
  ProjectStore,
  TriggerLog,
  RepoCheck,
  Clock,
  IdGenerator,
  LiveFeed,
  Publisher,
  SessionLog,
  TaskRunner,
  ScheduleCatalog,
  TaskPorts,
  WebhookCatalog,
  TemplateCatalog,
  Workspaces,
} from './application/ports.js';
import { ToolServerCatalog } from './application/tool-server-ports.js';
import { ChainPicker, NewCards } from './application/new-cards.js';
import { Attachments, ReadAttachmentHandler } from './application/attachments.js';
import { Projects, StartRepo } from './application/projects.js';
import {
  ArchiveProjectHandler,
  SetProjectIssuesHandler,
  SetProjectToolServersHandler,
  SetProjectColorHandler,
  SetProjectReviewHandler,
  GetToolServersHandler,
  CreateProjectHandler,
  EditProjectHandler,
  GetProjectsHandler,
} from './application/project-commands.js';
import { GitRepoCheck } from './infrastructure/git-repo-check.js';
import { branchProviders } from './branches.module.js';
import { SqliteProjectStore } from './infrastructure/sqlite/sqlite-project-store.js';
import { ProjectsController } from './interface/http/projects.controller.js';
import { GetSchedulesHandler } from './application/schedule-queries.js';
import { ScheduleRunner } from './application/schedule-runner.js';
import { IssueSync } from './application/issue-sync.js';
import { issueProviders } from './issues.module.js';
import { CallWebhookHandler, GetWebhooksHandler } from './application/webhook-calls.js';
import { FileTaskPorts } from './infrastructure/file-task-ports.js';
import { FileToolServerCatalog } from './infrastructure/file-tool-server-catalog.js';
import { FileWebhookCatalog } from './infrastructure/file-webhook-catalog.js';
import { WebhooksController } from './interface/http/webhooks.controller.js';
import { SchedulesController } from './interface/http/schedules.controller.js';
import { AgentsController } from './interface/http/agents.controller.js';
import { TemplatesController } from './interface/http/templates.controller.js';
import { SqliteTriggerLog } from './infrastructure/sqlite/sqlite-trigger-log.js';
import {
  DeleteTriggerHandler,
  MakeWebhookSecretHandler,
  SaveScheduleHandler,
  SaveWebhookHandler,
  TriggerChecks,
} from './application/trigger-commands.js';
import { FileScheduleCatalog } from './infrastructure/file-schedule-catalog.js';
import { CardBackground, TaskBriefs, TaskLauncher } from './application/task-launcher.js';
import { TaskRecovery } from './application/task-recovery.js';
import { TaskSession } from './application/task-session.js';
import { SchedulingSettings, TaskScheduler } from './application/task-scheduler.js';
import { boardQueryProviders } from './board-queries.module.js';
import { StuckSettings, TaskWatch } from './application/task-watch.js';
import { MergePullRequestHandler } from './application/merge-pull-request.js';
import { GetPullRequestHandler, UpdatePullRequestHandler } from './application/update-pull-request.js';
import { RaiseCostLimitHandler } from './application/raise-cost-limit.js';
import { LessonDrafting } from './application/lesson-drafting.js';
import { GetLessonsHandler } from './application/lesson-queries.js';
import { AcceptLessonHandler, DiscardLessonHandler, RedraftLessonHandler } from './application/review-lesson.js';
import { SchedulerTimer } from './infrastructure/scheduler-timer.js';
import { ClaudeCliRunner } from './infrastructure/claude/claude-cli-runner.js';
import { loadConfig, type ServerConfig } from './infrastructure/config.js';
import { boardEnv } from './infrastructure/env-file.js';
import { secretVariables } from './infrastructure/secret-variables.js';
import { FileAgentCatalog } from './infrastructure/file-agent-catalog.js';
import { FileAgentInstructions } from './infrastructure/file-agent-instructions.js';
import { DataDirWorkFolders } from './infrastructure/data-dir-work-folders.js';
import { DataDirAttachmentFiles } from './infrastructure/data-dir-attachment-files.js';
import { FileTemplateCatalog } from './infrastructure/file-template-catalog.js';
import { GitWorkspaces } from './infrastructure/git-workspaces.js';
import { GitHubPublisher } from './infrastructure/github-publisher.js';
import { InMemoryLiveFeed } from './infrastructure/in-memory-live-feed.js';
import { openDatabase } from './infrastructure/sqlite/database.js';
import { SqliteCardStore } from './infrastructure/sqlite/sqlite-card-store.js';
import { SqliteSessionLog } from './infrastructure/sqlite/sqlite-session-log.js';
import { RandomIds, SystemClock } from './infrastructure/system.js';
import { BoardController } from './interface/http/board.controller.js';
import { CardsController, DEFAULT_REPO_PATH } from './interface/http/cards.controller.js';
import { LessonsController } from './interface/http/lessons.controller.js';
import { remoteAccessProviders } from './remote-access.module.js';

export const CONFIG = Symbol('CONFIG');
/** The variables set at start, with the board's env file under them; sessions never get it. */
const BOARD_ENV = Symbol('BOARD_ENV');
const DATABASE = Symbol('DATABASE');

/** Wires the board's ports to their adapters. Configuration comes from the environment at boot. */
@Module({
  imports: [CqrsModule],
  controllers: [
    CardsController,
    BoardController,
    LessonsController,
    WebhooksController,
    SchedulesController,
    ProjectsController,
    AgentsController,
    TemplatesController,
    LimitsController,
    AutoController,
    HelpController,
    StatsController,
  ],
  providers: [
    { provide: BOARD_ENV, useFactory: () => boardEnv(process.env, homedir()) },
    { provide: CONFIG, useFactory: (env: Record<string, string | undefined>) => loadConfig(env), inject: [BOARD_ENV] },
    ...remoteAccessProviders(CONFIG),
    { provide: DATABASE, useFactory: (c: ServerConfig) => openDatabase(c.databasePath), inject: [CONFIG] },
    { provide: DEFAULT_REPO_PATH, useFactory: (c: ServerConfig) => c.defaultRepoPath, inject: [CONFIG] },
    { provide: CardStore, useFactory: (db: DatabaseSync) => new SqliteCardStore(db), inject: [DATABASE] },
    { provide: ProjectStore, useFactory: (db: DatabaseSync) => new SqliteProjectStore(db), inject: [DATABASE] },
    { provide: RepoCheck, useClass: GitRepoCheck },
    { provide: StartRepo, useFactory: (c: ServerConfig) => new StartRepo(c.defaultRepoPath), inject: [CONFIG] },
    Projects,
    CreateProjectHandler,
    EditProjectHandler,
    ArchiveProjectHandler,
    SetProjectIssuesHandler,
    SetProjectToolServersHandler,
    SetProjectColorHandler,
    SetProjectReviewHandler,
    GetToolServersHandler,
    GetProjectsHandler,
    ...branchProviders(),
    { provide: SessionLog, useFactory: (db: DatabaseSync) => new SqliteSessionLog(db), inject: [DATABASE] },
    { provide: TriggerLog, useFactory: (db: DatabaseSync) => new SqliteTriggerLog(db), inject: [DATABASE] },
    TriggerChecks,
    SaveScheduleHandler,
    SaveWebhookHandler,
    DeleteTriggerHandler,
    MakeWebhookSecretHandler,
    { provide: Clock, useClass: SystemClock },
    { provide: IdGenerator, useClass: RandomIds },
    { provide: LiveFeed, useClass: InMemoryLiveFeed },
    {
      provide: Workspaces,
      useFactory: (c: ServerConfig) =>
        new GitWorkspaces(join(c.dataDir, 'npm-cache'), undefined, secretVariables(c.toolsDir, c.webhooksDir)),
      inject: [CONFIG],
    },
    { provide: Publisher, useFactory: (c: ServerConfig) => new GitHubPublisher(c.ghBin), inject: [CONFIG] },
    { provide: AgentFiles, useFactory: (c: ServerConfig) => new FileAgentCatalog(c.agentsDir), inject: [CONFIG] },
    ...limitProviders(CONFIG, DATABASE),
    ...autoProviders(DATABASE),
    ...agentProviders(CONFIG),
    ...helpProviders(CONFIG),
    ...archiveProviders(),
    ...reviewProviders(),
    ...sessionProviders(CONFIG),
    ...toolchainProviders(CONFIG),
    {
      provide: WorkFolders,
      useFactory: (c: ServerConfig) => new DataDirWorkFolders(join(c.dataDir, 'work')),
      inject: [CONFIG],
    },
    {
      provide: AttachmentFiles,
      useFactory: (c: ServerConfig) => new DataDirAttachmentFiles(c.dataDir),
      inject: [CONFIG],
    },
    {
      provide: AgentInstructions,
      useFactory: (c: ServerConfig) => new FileAgentInstructions(c.agentsDir),
      inject: [CONFIG],
    },
    {
      provide: TemplateCatalog,
      useFactory: (c: ServerConfig) => new FileTemplateCatalog(c.templatesDir),
      inject: [CONFIG],
    },
    {
      provide: TaskRunner,
      useFactory: (c: ServerConfig) =>
        new ClaudeCliRunner({
          claudeBin: c.claudeBin,
          dataDir: c.dataDir,
          secrets: secretVariables(c.toolsDir, c.webhooksDir),
        }),
      inject: [CONFIG],
    },
    {
      provide: SchedulingSettings,
      useFactory: (c: ServerConfig) => new SchedulingSettings(c.maxRunning, c.usageHold),
      inject: [CONFIG],
    },
    {
      provide: StuckSettings,
      useFactory: (c: ServerConfig) => new StuckSettings(c.stuckQuietMinutes, c.stuckRepeats),
      inject: [CONFIG],
    },
    {
      provide: CardCost,
      useFactory: (limits: Limits, log: SessionLog) => new CardCost(limits, log),
      inject: [Limits, SessionLog],
    },
    {
      provide: ScheduleCatalog,
      useFactory: (c: ServerConfig) => new FileScheduleCatalog(c.schedulesDir, c.defaultRepoPath),
      inject: [CONFIG],
    },
    {
      provide: SchedulerTimer,
      useFactory: (s: TaskScheduler, r: ScheduleRunner, i: IssueSync) => new SchedulerTimer(s, r, i),
      inject: [TaskScheduler, ScheduleRunner, IssueSync],
    },
    ...issueProviders(CONFIG),
    {
      provide: WebhookCatalog,
      useFactory: (c: ServerConfig, env: Record<string, string | undefined>) =>
        new FileWebhookCatalog(c.webhooksDir, c.defaultRepoPath, env, join(c.dataDir, 'webhook-secrets')),
      inject: [CONFIG, BOARD_ENV],
    },
    {
      provide: ToolServerCatalog,
      useFactory: (c: ServerConfig, env: Record<string, string | undefined>) =>
        new FileToolServerCatalog(c.toolsDir, c.boardDir, env),
      inject: [CONFIG, BOARD_ENV],
    },
    { provide: TaskPorts, useFactory: (c: ServerConfig) => new FileTaskPorts(c.dataDir), inject: [CONFIG] },
    CallWebhookHandler,
    GetWebhooksHandler,
    NewCards,
    Attachments,
    ChainPicker,
    ScheduleRunner,
    GetSchedulesHandler,
    CardAccess,
    ChainPolicy,
    Catalogs,
    WorkPlaces,
    TaskWatch,
    TaskSession,
    TaskLauncher,
    TaskBriefs,
    CardBackground,
    TaskScheduler,
    TaskRecovery,
    LessonDrafting,
    CreateCardHandler,
    MoveCardToReadyHandler,
    AnswerQuestionsHandler,
    RaiseCostLimitHandler,
    MergePullRequestHandler,
    UpdatePullRequestHandler,
    GetPullRequestHandler,
    PauseTaskHandler,
    ResumeTaskHandler,
    KillTaskHandler,
    GetBoardHandler,
    GetCardHandler,
    GetCardTraceHandler,
    ListCardFilesHandler,
    ReadCardFileHandler,
    ReadAttachmentHandler,
    ...boardQueryProviders(),
    GetLessonsHandler,
    AcceptLessonHandler,
    DiscardLessonHandler,
    RedraftLessonHandler,
  ],
  exports: [CONFIG],
})
export class BoardModule {}
