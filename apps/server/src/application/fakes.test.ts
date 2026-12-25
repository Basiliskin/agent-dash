// In-memory fakes for every port, shared by the application's unit tests. Not a test suite itself.
import { ProjectSetup } from './project-setup.js';
import type {
  Attachment,
  BoardEvent,
  CardId,
  JiraProject,
  LiveItem,
  ProjectEvent,
  ScheduleFields,
  SessionLineSummary,
  SessionLineView,
  TaskId,
  TriggerEvent,
  AgentEvent,
  TemplateEvent,
  BackupEvent,
  TriggerFields,
  WorkFileContentView,
  WorkFileView,
} from '@agent-board/events';
import { attachmentFileName } from '../domain/attachments.js';
import type { Card, Change, FailureAnalysis, Lesson } from '../domain/card.js';
import type { NewAgent } from '../domain/new-agent.js';
import { Attachments } from './attachments.js';
import type { Project, ProjectChange } from '../domain/project.js';
import type { PlanUsage } from '../domain/scheduling.js';
import { Projects, StartRepo } from './projects.js';
import { CardAccess } from './card-access.js';
import { BuildFolderCleanup } from './build-folder-cleanup.js';
import { CardCost, Catalogs, ChainPolicy } from './chain-policy.js';
import { WorkPlaces } from './work-places.js';
import { CheckRunner, ProjectChecks, type CheckSpec } from './project-checks.js';
import type { CheckRun } from '../domain/project-check.js';
import type {
  AgentProfile,
  BranchUpdate,
  CardSpec,
  PublishInput,
  PullRequestRef,
  PullRequestStatus,
  MergedPullRequest,
  AgentFile,
  RunListener,
  RunSpec,
  SessionLineInput,
  Template,
  WorktreeSpec,
} from './ports.js';
import {
  BuildFolders,
  ToolchainCatalog,
  type CleanedFiles,
  type ToolchainBuildFolder,
  type ToolchainFile,
} from './toolchain-ports.js';
import { Passwords, ServiceCatalog, ServiceServers, type ServiceFile, type ServiceRun } from './service-ports.js';
import { ServiceCleanup } from './service-cleanup.js';
import { TaskServices } from './task-services.js';
import { ToolServerCatalog, type ToolServerFile } from './tool-server-ports.js';
import { NOTHING_SAVED, type LimitsChange, type SavedLimits } from '../domain/limits.js';
import {
  AgentCatalog,
  AgentFiles,
  LimitStore,
  AgentInstructions,
  TaskPorts,
  ScheduleCatalog,
  IssueTracker,
  JiraTracker,
  NotOnGitHubError,
  WebhookCatalog,
  TriggerLog,
  AgentFolders,
  type ScheduleFile,
  type TrackedIssue,
  type WebhookFile,
  WorkFileNotFoundError,
  WorkFolders,
  AttachmentFiles,
  CardStore,
  ProjectStore,
  RepoCheck,
  Clock,
  IdGenerator,
  LiveFeed,
  GitHubError,
  MergeRefusedError,
  Publisher,
  PushFailedError,
  SessionLog,
  TaskRunner,
  TemplateCatalog,
  UnknownAgentError,
  UnknownTemplateError,
  Workspaces,
  type NewAttachment,
} from './ports.js';
import {
  FailureAnalyser,
  LessonDrafter,
  MainCheckout,
  SendBackDrafter,
  type Checkout,
  type DraftAnswer,
} from './sessions/ports.js';
import { LessonDrafting } from './lesson-drafting.js';
import { CardBackground, ProjectCatalogs, TaskBriefs, TaskLauncher } from './task-launcher.js';
import { ChainPicker, NewCards } from './new-cards.js';
import { ScheduleRunner } from './schedule-runner.js';
import { IssueSync, IssueSyncSettings } from './issue-sync.js';
import { IssueSources } from './project-issues.js';
import { BoardReads } from './card-queries.js';
import { SchedulingSettings, TaskScheduler } from './task-scheduler.js';
import { TicketCards } from './ticket-cards.js';
import { TaskSession } from './task-session.js';
import { StuckSettings, TaskWatch } from './task-watch.js';

export class InMemoryCardStore extends CardStore {
  readonly cards = new Map<CardId, Card>();
  readonly events: BoardEvent[] = [];
  readonly lessonsById = new Map<string, Lesson>();
  get(id: CardId): Card | undefined {
    return this.cards.get(id);
  }
  list(): Card[] {
    return [...this.cards.values()];
  }
  readonly analysesById = new Map<string, FailureAnalysis>();
  /** Makes the next `saveAll` throw before writing anything. */
  failSaveAll = false;
  save(change: Change): void {
    this.cards.set(change.card.id, change.card);
    this.events.push(...change.events);
    for (const lesson of change.lessons ?? []) this.lessonsById.set(lesson.id, lesson);
    for (const analysis of change.analyses ?? []) this.analysesById.set(analysis.id, analysis);
  }
  saveAll(changes: readonly Change[]): void {
    if (this.failSaveAll) throw new Error('disk full');
    for (const change of changes) this.save(change);
  }
  analyses(): FailureAnalysis[] {
    return [...this.analysesById.values()];
  }
  lessons(): Lesson[] {
    return [...this.lessonsById.values()];
  }
  history(id: CardId): BoardEvent[] {
    return this.events.filter((e) => e.cardId === id);
  }
}

export class InMemoryProjectStore extends ProjectStore {
  readonly projects = new Map<string, Project>();
  readonly events: ProjectEvent[] = [];
  get(id: string): Project | undefined {
    return this.projects.get(id);
  }
  list(): Project[] {
    return [...this.projects.values()];
  }
  save(change: ProjectChange): void {
    this.projects.set(change.project.id, change.project);
    this.events.push(change.event);
  }
  history(id: string): ProjectEvent[] {
    return this.events.filter((e) => e.projectId === id);
  }
}

/** Every folder is a usable repo, except those named in `problems`. */
export class FakeRepoCheck extends RepoCheck {
  readonly problems = new Map<string, string>();
  problem(folder: string): Promise<string | undefined> {
    return Promise.resolve(this.problems.get(folder));
  }
}

export class InMemorySessionLog extends SessionLog {
  readonly lines: SessionLineView[] = [];
  private seq = 0;
  append(input: SessionLineInput): SessionLineView[] {
    this.seq += 1;
    const views = input.summaries.map((s, i) => ({
      ...s,
      id: `${String(this.seq)}.${String(i)}`,
      taskId: input.taskId,
      at: input.at,
    }));
    this.lines.push(...views.map((v) => ({ ...v, cardId: input.cardId })));
    return views;
  }
  listForCard(cardId: CardId): SessionLineView[] {
    return this.lines.filter((l) => (l as SessionLineView & { cardId: CardId }).cardId === cardId);
  }
  lastResult(taskId: TaskId): SessionLineSummary | undefined {
    return this.lines.filter((l) => l.taskId === taskId && l.kind === 'result').at(-1);
  }
  resultsForCard(cardId: CardId): SessionLineView[] {
    return this.listForCard(cardId).filter((l) => l.kind === 'result');
  }
  usage: PlanUsage | undefined;
  latestUsage(): PlanUsage | undefined {
    return this.usage;
  }
}

export class FixedClock extends Clock {
  /** Tests move it forward to make time pass. */
  at = '2026-11-13T10:00:00.000Z';
  now(): string {
    return this.at;
  }
}

export class SequentialIds extends IdGenerator {
  private n = 0;
  next(): string {
    this.n += 1;
    return `id-${String(this.n)}`;
  }
}

export class FakeWorkspaces extends Workspaces {
  readonly prepared: WorktreeSpec[] = [];
  readonly removed: WorktreeSpec[] = [];
  failPrepare = false;
  failRemove = false;
  plan(input: { repoPath: string; taskId: TaskId }): { worktreePath: string; branch: string } {
    return { worktreePath: `/wt/${input.taskId}`, branch: `task/${input.taskId}` };
  }
  /** The setup notes `prepare` gives. */
  notes: string[] = [];
  prepare(spec: WorktreeSpec): Promise<string[]> {
    if (this.failPrepare) return Promise.reject(new Error('git worktree add failed'));
    this.prepared.push(spec);
    return Promise.resolve([...this.notes]);
  }
  /** What `hasMerged` answers. */
  merged = true;
  hasMerged(): Promise<boolean> {
    return Promise.resolve(this.merged);
  }
  /** What `commits` answers, and the bases it was asked about. */
  branchCommits: string[] = ['abc1 Work'];
  readonly commitBases: (string | undefined)[] = [];
  failCommits = false;
  commits(input: { base?: string }): Promise<string[]> {
    if (this.failCommits) return Promise.reject(new Error('git log failed'));
    this.commitBases.push(input.base);
    return Promise.resolve([...this.branchCommits]);
  }
  /** The worktrees `mayExist` finds: every one, until a test names those that are left. */
  left: ReadonlySet<string> | undefined;
  mayExist({ path }: { path: string }): boolean {
    return this.left?.has(path) ?? true;
  }
  remove(spec: WorktreeSpec): Promise<void> {
    if (this.failRemove) return Promise.reject(new Error('git worktree remove failed'));
    this.removed.push(spec);
    return Promise.resolve();
  }
}

export class FakePublisher extends Publisher {
  readonly published: PublishInput[] = [];
  result: { pullRequestUrl?: string } = { pullRequestUrl: 'https://github.com/o/r/pull/1' };
  fail = false;
  publish(input: PublishInput): Promise<{ pullRequestUrl?: string }> {
    if (this.fail) return Promise.reject(new PushFailedError(input.branch, 'push rejected'));
    this.published.push(input);
    return Promise.resolve(this.result);
  }
  readonly merged: string[] = [];
  mergeRefusal: string | undefined;
  /** The files every merged pull request changed. */
  mergedFiles: string[] = ['src/app.ts'];
  merge(input: { repoPath: string; pullRequestUrl: string }): Promise<MergedPullRequest> {
    if (this.mergeRefusal !== undefined) {
      return Promise.reject(new MergeRefusedError(input.pullRequestUrl, this.mergeRefusal));
    }
    this.merged.push(input.pullRequestUrl);
    return Promise.resolve({ files: this.mergedFiles });
  }
  /** What `status` answers. */
  pullRequest: PullRequestStatus = {
    state: 'open',
    mergeable: 'clean',
    base: 'main',
    head: 'task/pr',
    checks: 'passing',
  };
  status(): Promise<PullRequestStatus> {
    return Promise.resolve(this.pullRequest);
  }
  readonly updated: (PullRequestRef & { branch: string })[] = [];
  updateOutcome: BranchUpdate['outcome'] = 'updated';
  update(input: PullRequestRef & { branch: string }): Promise<BranchUpdate> {
    if (this.fail) return Promise.reject(new GitHubError('Could not fetch main: no network'));
    this.updated.push(input);
    return Promise.resolve({ base: this.pullRequest.base, outcome: this.updateOutcome });
  }
  readonly kept: { repoPath: string; branch: string }[] = [];
  keep(input: { repoPath: string; branch: string }): Promise<{ recordUrl?: string }> {
    if (this.fail) return Promise.reject(new PushFailedError(input.branch, 'push rejected'));
    this.kept.push(input);
    return Promise.resolve({ recordUrl: `https://github.com/o/r/tree/${input.branch}` });
  }
}

export class FakeRunner extends TaskRunner {
  readonly started: { spec: RunSpec; listener: RunListener }[] = [];
  readonly stopped: string[] = [];
  /** Tasks whose sessions are running; `stop` answers whether the task was among them. */
  readonly running = new Set<string>();
  start(spec: RunSpec, listener: RunListener): void {
    this.started.push({ spec, listener });
    this.running.add(spec.taskId);
  }
  stop(taskId: string): Promise<boolean> {
    this.stopped.push(taskId);
    return Promise.resolve(this.running.delete(taskId));
  }
  /** Each new time limit given to a running session, in order. */
  readonly retimed: { taskId: string; timeLimitMinutes: number }[] = [];
  retime(taskId: string, timeLimitMinutes: number): void {
    this.retimed.push({ taskId, timeLimitMinutes });
  }
}

export class RecordingFeed extends LiveFeed {
  readonly published: { cardId: CardId; item: LiveItem }[] = [];
  publish(cardId: CardId, item: LiveItem): void {
    this.published.push({ cardId, item });
  }
  subscribe(): () => void {
    return () => undefined;
  }
}

/** builder, investigator and reviewer; only the builder can change files. */
export class FakeAgents extends AgentCatalog {
  readonly names = ['builder', 'investigator', 'reviewer'];
  /** The tool servers each agent names; none unless a test sets them. */
  readonly servers = new Map<string, string[]>();
  /** Each agent's task cost limit; none unless a test sets one. */
  readonly taskCost = new Map<string, number>();
  /** The agents told how to propose cards; none unless a test adds one. */
  readonly makesCards = new Set<string>();
  /** The agents told how to propose findings, which wait in Backlog; none unless a test adds one. */
  readonly findings = new Set<string>();
  /** The agents the card stops after by default; none unless a test adds one. */
  readonly stops = new Set<string>();
  /** The agents that review, so they can be a project's review steps; none unless a test adds one. */
  readonly reviews = new Set<string>();
  failList = false;
  list(): Promise<AgentProfile[]> {
    if (this.failList) return Promise.reject(new Error('agents folder unreadable'));
    return Promise.all(this.names.map((name) => this.profile(name)));
  }
  profile(agent: string): Promise<AgentProfile> {
    if (!this.names.includes(agent)) return Promise.reject(new UnknownAgentError(agent));
    return Promise.resolve({
      name: agent,
      role: `Role of ${agent}.`,
      tools: agent === 'builder' ? ['Read', 'Edit'] : ['Read'],
      maxTurns: 40,
      timeLimitMinutes: 20,
      mcp: this.servers.get(agent) ?? [],
      ...(this.makesCards.has(agent) ? { makesCards: true } : {}),
      ...(this.findings.has(agent) ? { makesCards: 'findings' as const } : {}),
      ...(this.stops.has(agent) ? { checkpoint: 'fresh' as const } : {}),
      ...(this.reviews.has(agent) ? { reviews: true as const } : {}),
      ...Object.fromEntries(
        [...this.taskCost].filter(([name]) => name === agent).map(([, usd]) => ['taskCostUsd', usd]),
      ),
    });
  }
}

/** builder and reviewer as their folders hold them; the reviewer's file sets its turns. */
export class FakeAgentFiles extends AgentFiles {
  readonly files: AgentFile[] = [
    { name: 'builder', role: 'Build.', tools: ['Edit'], mcp: [], limits: {} },
    { name: 'reviewer', role: 'Review.', tools: ['Read'], mcp: [], limits: { maxTurns: 30 } },
  ];
  list(): Promise<AgentFile[]> {
    return Promise.resolve(this.files);
  }
  file(agent: string): Promise<AgentFile> {
    const found = this.files.find((f) => f.name === agent);
    return found ? Promise.resolve(found) : Promise.reject(new UnknownAgentError(agent));
  }
}

/** The limits the user saved, and every change saved, in memory. */
export class InMemoryLimitStore extends LimitStore {
  current: SavedLimits = NOTHING_SAVED;
  readonly changes: LimitsChange[] = [];
  saved(): SavedLimits {
    return this.current;
  }
  save(change: LimitsChange): void {
    this.changes.push(change);
    const { agent, values } = change;
    this.current =
      agent === undefined
        ? { ...this.current, defaults: values }
        : { ...this.current, agents: { ...this.current.agents, [agent]: values } };
  }
}

/** Tool server files, none until a test adds them. */
export class FakeToolServers extends ToolServerCatalog {
  files: ToolServerFile[] = [];
  list(): Promise<ToolServerFile[]> {
    return Promise.resolve(this.files);
  }
}

/**
 * Runs no command: each check answers `result`, or rejects with `fail`, and is remembered. While `hold` is set, a check
 * waits for `release()`.
 */
export class FakeCheckRunner extends CheckRunner {
  readonly specs: CheckSpec[] = [];
  result: Omit<CheckRun, 'command'> = { passed: true, exitCode: 0, durationMs: 1000, output: 'all good' };
  fail = false;
  hold = false;
  private waiting: (() => void)[] = [];
  run(spec: CheckSpec): Promise<CheckRun> {
    this.specs.push(spec);
    const answer = (): Promise<CheckRun> =>
      this.fail ? Promise.reject(new Error('sh failed')) : Promise.resolve({ command: spec.command, ...this.result });
    if (!this.hold) return answer();
    return new Promise<void>((resolve) => this.waiting.push(resolve)).then(answer);
  }
  /** Lets every held check finish. */
  release(): void {
    this.hold = false;
    for (const go of this.waiting.splice(0)) go();
  }
}

/** Toolchain files, none until a test adds them. */
export class FakeToolchains extends ToolchainCatalog {
  files: ToolchainFile[] = [];
  list(): Promise<ToolchainFile[]> {
    return Promise.resolve(this.files);
  }
}

/** Service files, none until a test adds them. */
export class FakeServices extends ServiceCatalog {
  files: ServiceFile[] = [];
  list(): Promise<ServiceFile[]> {
    return Promise.resolve(this.files);
  }
}

/**
 * Service servers in memory: every host and port answers but those in `silent`, and each command gets the result
 * `results` gives its program, `{ ok: true }` when it gives none. Every check and command is remembered.
 */
export class FakeServiceServers extends ServiceServers {
  readonly asked: { host: string; port: number; timeoutMs: number }[] = [];
  readonly ran: { command: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
  silent = new Set<string>();
  results = new Map<string, ServiceRun>();
  answers(host: string, port: number, timeoutMs: number): Promise<boolean> {
    this.asked.push({ host, port, timeoutMs });
    return Promise.resolve(!this.silent.has(`${host}:${String(port)}`));
  }
  run(command: readonly string[], env: Readonly<Record<string, string>>): Promise<ServiceRun> {
    this.ran.push({ command, env });
    return Promise.resolve(this.results.get(command.join(' ')) ?? { ok: true });
  }
  /** What `lines` gives for each command, by its text; nothing for any other, as when it fails. */
  printed = new Map<string, readonly string[]>();
  lines(command: readonly string[]): Promise<readonly string[] | undefined> {
    return Promise.resolve(this.printed.get(command.join(' ')));
  }
}

/** Passwords that are always `pw-secret`. */
export class FakePasswords extends Passwords {
  make(): string {
    return 'pw-secret';
  }
}

/**
 * Shared build folders in memory. Every checkout's own names are `names`, unless it is in `unreadable`; each clean
 * deletes `result`, or rejects with `fail`, and is remembered. While `hold` is set, a clean waits for `release()`.
 */
export class FakeBuildFolders extends BuildFolders {
  readonly read: string[] = [];
  readonly cleaned: { buildFolder: ToolchainBuildFolder; names: readonly string[] }[] = [];
  names: readonly string[] | undefined = ['rent_core'];
  readonly unreadable = new Set<string>();
  result: CleanedFiles = { files: 3, bytes: 3000 };
  fail = false;
  hold = false;
  private waiting: (() => void)[] = [];
  ownNames(input: { checkout: string }): Promise<readonly string[] | undefined> {
    if (this.unreadable.has(input.checkout)) return Promise.reject(new Error('could not find Cargo.toml'));
    this.read.push(input.checkout);
    return Promise.resolve(this.names);
  }
  async clean(input: { buildFolder: ToolchainBuildFolder; names: readonly string[] }): Promise<CleanedFiles> {
    if (this.hold) await new Promise<void>((resolve) => this.waiting.push(resolve));
    if (this.fail) throw new Error('EACCES');
    this.cleaned.push(input);
    return this.result;
  }
  release(): void {
    for (const resolve of this.waiting.splice(0)) resolve();
  }
}

/** Gives every task port 4517, counting the asks. */
export class FakeTaskPorts extends TaskPorts {
  asked = 0;
  portFor(): Promise<number> {
    this.asked += 1;
    return Promise.resolve(4517);
  }
}

/** General-work folders at `/work/<cardId>`, remembering which were created and which hold a report. */
export class FakeWorkFolders extends WorkFolders {
  readonly created: string[] = [];
  readonly reports = new Set<string>();
  /** Each card's files, by path inside its folder. */
  readonly files = new Map<string, Record<string, string>>();
  fail = false;
  pathFor(cardId: string): string {
    return `/work/${cardId}`;
  }
  async create(cardId: string): Promise<string> {
    await Promise.resolve();
    if (this.fail) throw new Error('cannot create folder');
    this.created.push(cardId);
    return this.pathFor(cardId);
  }
  async hasReport(cardId: string): Promise<boolean> {
    await Promise.resolve();
    return this.reports.has(cardId);
  }
  list(cardId: string): Promise<WorkFileView[]> {
    const files = Object.entries(this.files.get(cardId) ?? {});
    return Promise.resolve(files.map(([path, text]) => ({ path, size: text.length })));
  }
  read(cardId: string, path: string): Promise<WorkFileContentView> {
    const text = this.files.get(cardId)?.[path];
    if (text === undefined) return Promise.reject(new WorkFileNotFoundError(path));
    return Promise.resolve({ path, size: text.length, text });
  }
}

/** Attachment folders at `/attachments/<cardId>`, holding each saved file's contents by its kept name. */
export class FakeAttachmentFiles extends AttachmentFiles {
  readonly saved = new Map<string, Uint8Array>();
  fail = false;
  folder(cardId: string): string {
    return `/attachments/${cardId}`;
  }
  save(cardId: string, files: readonly NewAttachment[]): Promise<void> {
    if (this.fail) return Promise.reject(new Error('cannot write attachments'));
    for (const file of files) this.saved.set(`${this.folder(cardId)}/${attachmentFileName(file)}`, file.bytes);
    return Promise.resolve();
  }
  read(cardId: string, attachment: Attachment): Promise<Uint8Array> {
    return Promise.resolve(
      this.saved.get(`${this.folder(cardId)}/${attachmentFileName(attachment)}`) ?? new Uint8Array(),
    );
  }
}

/** Each agent's role.md in memory, as FakeAgents describes it until written. */
export class FakeInstructions extends AgentInstructions {
  readonly roles = new Map<string, string>();
  failWrite = false;
  constructor(private readonly agents: FakeAgents) {
    super();
  }
  async read(agent: string): Promise<string> {
    return this.roles.get(agent) ?? (await this.agents.profile(agent)).role;
  }
  async write(agent: string, role: string): Promise<void> {
    await this.read(agent);
    if (this.failWrite) throw new Error('disk full');
    this.roles.set(agent, role);
  }
}

/** Answers every drafting prompt with `answer`, or fails when `fail` is set. */
export class FakeSendBackDrafter extends SendBackDrafter {
  readonly prompts: string[] = [];
  answer: DraftAnswer = { text: '<comment>Free port 3000, then run the tests once.</comment>', costUsd: 0.03 };
  fail = false;
  draft(prompt: string): Promise<DraftAnswer> {
    this.prompts.push(prompt);
    return this.fail ? Promise.reject(new Error('claude exited with 1')) : Promise.resolve(this.answer);
  }
}

export class FakeDrafter extends LessonDrafter {
  readonly prompts: string[] = [];
  answer: DraftAnswer = {
    text: '<decision>change</decision><why>Run the tests first.</why><instructions>Run the tests.</instructions>',
    costUsd: 0.004,
  };
  fail = false;
  draft(prompt: string): Promise<DraftAnswer> {
    this.prompts.push(prompt);
    return this.fail ? Promise.reject(new Error('claude exited with 1')) : Promise.resolve(this.answer);
  }
}

/** Checkouts at `/analysis/<id>` of main at commit abc123, remembering which were opened and closed. */
export class FakeCheckout extends MainCheckout {
  readonly opened: { repoPath: string; analysisId: string }[] = [];
  readonly closed: string[] = [];
  fail = false;
  failClose = false;
  open(input: { repoPath: string; analysisId: string }): Promise<Checkout> {
    if (this.fail) return Promise.reject(new Error('git fetch failed: no network'));
    this.opened.push(input);
    const path = `/analysis/${input.analysisId}`;
    return Promise.resolve({
      path,
      base: 'main',
      commit: 'abc123',
      close: () => {
        if (this.failClose) return Promise.reject(new Error('git worktree remove failed'));
        this.closed.push(path);
        return Promise.resolve();
      },
    });
  }
}

/** Answers every analysis with `answer`, or what it makes of the prompt; fails when `fail` is set. Counts how many ran at once. */
export class FakeAnalyser extends FailureAnalyser {
  readonly prompts: string[] = [];
  answer: DraftAnswer | ((prompt: string) => DraftAnswer) = {
    text: '<analysis>{"proposals":[]}</analysis>',
    costUsd: 0.25,
  };
  fail = false;
  running = 0;
  mostAtOnce = 0;
  async analyse(input: { prompt: string }): Promise<DraftAnswer> {
    this.prompts.push(input.prompt);
    this.running += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.running);
    await new Promise((resolve) => setImmediate(resolve));
    this.running -= 1;
    if (this.fail) throw new Error('claude exited with 1');
    return typeof this.answer === 'function' ? this.answer(input.prompt) : this.answer;
  }
}

/** Schedule files in memory; `save` keeps what it is given, as the file would hold it. */
export class FakeSchedules extends ScheduleCatalog {
  files: ScheduleFile[] = [];
  list(): Promise<ScheduleFile[]> {
    return Promise.resolve(this.files);
  }
  save(name: string, fields: ScheduleFields): Promise<void> {
    const { cron, ...card } = fields;
    const schedule = { name, cron, card: cardSpec(card) };
    this.files = [...this.files.filter((f) => f.name !== name), { name, schedule }];
    return Promise.resolve();
  }
  remove(name: string): Promise<void> {
    this.files = this.files.filter((f) => f.name !== name);
    return Promise.resolve();
  }
}

/** Webhook files and the secrets the board keeps, in memory. */
export class FakeWebhooks extends WebhookCatalog {
  files: WebhookFile[] = [];
  readonly secrets = new Map<string, string>();
  list(): Promise<WebhookFile[]> {
    return Promise.resolve(this.files);
  }
  save(name: string, fields: TriggerFields, given?: string | null): Promise<void> {
    const old = this.files.find((f) => f.name === name);
    const kept = old !== undefined && 'webhook' in old ? old.webhook.secretEnv : undefined;
    const secretEnv = given === null ? undefined : (given ?? kept);
    const secret = secretEnv === undefined ? (this.secrets.get(name) ?? '') : 'from-env';
    const webhook = { name, ...(secretEnv === undefined ? {} : { secretEnv }), secret, card: cardSpec(fields) };
    this.files = [...this.files.filter((f) => f.name !== name), { name, webhook }];
    return Promise.resolve();
  }
  remove(name: string): Promise<void> {
    this.files = this.files.filter((f) => f.name !== name);
    this.secrets.delete(name);
    return Promise.resolve();
  }
  makeSecret(name: string): Promise<string> {
    const secret = `secret-${String(this.secrets.size + 1)}`;
    this.secrets.set(name, secret);
    return Promise.resolve(secret);
  }
  keepSecret(name: string, secret: string): Promise<void> {
    this.secrets.set(name, secret);
    return Promise.resolve();
  }
  secretEnv(name: string): Promise<string | undefined> {
    const file = this.files.find((f) => f.name === name);
    return Promise.resolve(file !== undefined && 'webhook' in file ? file.webhook.secretEnv : undefined);
  }
}

/** The record of schedule, webhook and agent changes, in memory. */
export class FakeTriggerLog extends TriggerLog {
  readonly events: (TriggerEvent | AgentEvent | TemplateEvent | BackupEvent)[] = [];
  append(event: TriggerEvent | AgentEvent | TemplateEvent | BackupEvent): void {
    this.events.push(event);
  }
}

/** New agent folders, kept in memory; the agents they make join the fake catalog. */
export class FakeAgentFolders extends AgentFolders {
  readonly made: NewAgent[] = [];
  constructor(private readonly agents: FakeAgents) {
    super();
  }
  create(agent: NewAgent): Promise<void> {
    this.made.push(agent);
    this.agents.names.push(agent.name);
    return Promise.resolve();
  }
}

function cardSpec(fields: TriggerFields): CardSpec {
  const { work, ...rest } = fields;
  return { ...rest, work: work === 'general' ? { kind: 'general' } : { kind: 'repo', repoPath: '/repo' } };
}

/** GitHub Issues in memory: set `issues`, `states` and `writers`; `comments` records what was posted. */
export class FakeIssues extends IssueTracker {
  issues: TrackedIssue[] = [];
  /** Issues no longer listed, by number: closed, or open with these labels. */
  readonly states = new Map<number, { open: boolean; labels: string[] }>();
  /** Issues whose label a writer added. */
  readonly writers = new Set<number>();
  readonly comments: { folder: string; issue: number; body: string }[] = [];
  /** Issues on other folders' repos, by folder; `issues` are on every folder not listed here. */
  readonly byFolder = new Map<string, TrackedIssue[]>();
  /** Folders whose repo has no GitHub origin. */
  readonly offGitHub = new Set<string>();
  /** Makes `repo` fail with this message, as when `gh` cannot reach GitHub. */
  unavailable: string | undefined;
  failComments = false;
  writerChecks = 0;

  repo(folder: string): Promise<string> {
    if (this.offGitHub.has(folder)) return Promise.reject(new NotOnGitHubError(folder));
    if (this.unavailable !== undefined) return Promise.reject(new Error(this.unavailable));
    return Promise.resolve(folder === '/repo' ? 'owner/repo' : `owner${folder}`);
  }
  labelled(folder: string): Promise<TrackedIssue[]> {
    return Promise.resolve(this.byFolder.get(folder) ?? this.issues);
  }
  state(_folder: string, issue: number): Promise<{ open: boolean; labels: string[] }> {
    return Promise.resolve(this.states.get(issue) ?? { open: true, labels: ['agent-board'] });
  }
  labelledByWriter(_folder: string, issue: number): Promise<boolean> {
    this.writerChecks += 1;
    return Promise.resolve(this.writers.has(issue));
  }
  /** Logins with write access; `canWrite` fails for "broken". */
  readonly canPush = new Set<string>();
  canWrite(_folder: string, login: string): Promise<boolean> {
    if (login === 'broken') return Promise.reject(new Error('gh cannot reach GitHub'));
    return Promise.resolve(this.canPush.has(login));
  }
  comment(folder: string, issue: number, body: string): Promise<string> {
    if (this.failComments) return Promise.reject(new Error('gh: network down'));
    this.comments.push({ folder, issue, body });
    return Promise.resolve(`https://github.com/owner/repo/issues/${String(issue)}#issuecomment-1`);
  }
}

/** Jira issues in memory, for every Jira project: set `issues`, `states` and `mine`; `comments` records posts. */
export class FakeJira extends JiraTracker {
  issues: TrackedIssue[] = [];
  /** Issues no longer listed, by key: Done, or not Done with these labels. */
  readonly states = new Map<string, { open: boolean; labels: string[] }>();
  /** Issues whose label the token's own account added. */
  readonly mine = new Set<string>();
  readonly comments: { project: JiraProject; key: string; body: string }[] = [];
  /** Makes `describe` fail with this message, as when the token is refused. */
  unavailable: string | undefined;

  describe(project: JiraProject): Promise<string> {
    if (this.unavailable !== undefined) return Promise.reject(new Error(this.unavailable));
    return Promise.resolve(`${project.key} on ${project.site}`);
  }
  labelled(): Promise<TrackedIssue[]> {
    return Promise.resolve(this.issues);
  }
  state(_project: JiraProject, key: string): Promise<{ open: boolean; labels: string[] }> {
    return Promise.resolve(this.states.get(key) ?? { open: true, labels: ['agent-board'] });
  }
  labelledByMe(_project: JiraProject, key: string): Promise<boolean> {
    return Promise.resolve(this.mine.has(key));
  }
  /** Issues whose text only the board's own account wrote, by key. */
  readonly writtenByMine = new Set<string>();
  writtenByMe(_project: JiraProject, key: string): Promise<boolean> {
    return Promise.resolve(this.writtenByMine.has(key));
  }
  comment(project: JiraProject, key: string, body: string): Promise<string> {
    this.comments.push({ project, key, body });
    return Promise.resolve(`https://${project.site}/browse/${key}?focusedCommentId=1`);
  }
}

export class FakeTemplates extends TemplateCatalog {
  readonly templates: Template[] = [
    {
      name: 'build',
      summary: 'Build, then review',
      tasks: [
        { agent: 'builder', title: 'Build it' },
        { agent: 'reviewer', title: 'Review it' },
      ],
    },
  ];
  list(): Promise<Template[]> {
    return Promise.resolve(this.templates);
  }
  template(name: string): Promise<Template> {
    const found = this.templates.find((t) => t.name === name);
    return found ? Promise.resolve(found) : Promise.reject(new UnknownTemplateError(name));
  }
  create(template: Template): Promise<void> {
    this.templates.push(template);
    return Promise.resolve();
  }
}

/** Everything wired together the way Nest would, with fakes at every port. */
export interface FakeApp {
  readonly store: InMemoryCardStore;
  readonly log: InMemorySessionLog;
  readonly clock: FixedClock;
  readonly feed: RecordingFeed;
  readonly runner: FakeRunner;
  readonly workspaces: FakeWorkspaces;
  readonly publisher: FakePublisher;
  readonly cards: CardAccess;
  readonly session: TaskSession;
  readonly checkRunner: FakeCheckRunner;
  readonly checks: ProjectChecks;
  readonly launcher: TaskLauncher;
  readonly agents: FakeAgents;
  readonly templates: FakeTemplates;
  readonly policy: ChainPolicy;
  readonly scheduler: TaskScheduler;
  readonly reads: BoardReads;
  readonly watch: TaskWatch;
  readonly drafter: FakeDrafter;
  readonly drafting: LessonDrafting;
  readonly instructions: FakeInstructions;
  readonly folders: FakeWorkFolders;
  readonly schedules: FakeSchedules;
  readonly newCards: NewCards;
  readonly scheduleRunner: ScheduleRunner;
  readonly issues: FakeIssues;
  readonly jira: FakeJira;
  readonly issueSync: IssueSync;
  readonly projectStore: InMemoryProjectStore;
  readonly repos: FakeRepoCheck;
  readonly projects: Projects;
  readonly toolServers: FakeToolServers;
  readonly toolchains: FakeToolchains;
  readonly services: FakeServices;
  readonly serviceServers: FakeServiceServers;
  readonly serviceCleanup: ServiceCleanup;
  readonly taskServices: TaskServices;
  readonly buildFolders: FakeBuildFolders;
  readonly builds: BuildFolderCleanup;
  readonly ports: FakeTaskPorts;
  readonly chains: ChainPicker;
  readonly attachmentFiles: FakeAttachmentFiles;
  readonly attachments: Attachments;
  readonly tickets: TicketCards;
  readonly setup: ProjectSetup;
}

export function fakeApp(): FakeApp {
  const store = new InMemoryCardStore();
  const log = new InMemorySessionLog();
  const clock = new FixedClock();
  const feed = new RecordingFeed();
  const runner = new FakeRunner();
  const workspaces = new FakeWorkspaces();
  const publisher = new FakePublisher();
  const projectStore = new InMemoryProjectStore();
  const cards = new CardAccess(store, clock, new SequentialIds(), feed);
  const agents = new FakeAgents();
  const templates = new FakeTemplates();
  const folders = new FakeWorkFolders();
  const toolchains = new FakeToolchains();
  const services = new FakeServices();
  const buildFolders = new FakeBuildFolders();
  const builds = new BuildFolderCleanup(cards, projectStore, toolchains, buildFolders);
  const serviceServers = new FakeServiceServers();
  const serviceCleanup = new ServiceCleanup(cards, services, serviceServers, workspaces);
  const taskServices = new TaskServices(serviceServers, new FakePasswords(), cards, serviceCleanup);
  const places = new WorkPlaces(workspaces, folders, builds, taskServices);
  const cost = new CardCost({ cardCostUsd: () => 5 }, log);
  const policy = new ChainPolicy(new Catalogs(agents, templates), places, cards, cost);
  const checkRunner = new FakeCheckRunner();
  const checks = new ProjectChecks(projectStore, toolchains, workspaces, checkRunner);
  const session = new TaskSession(cards, log, policy, checks);
  const repos = new FakeRepoCheck();
  const projects = new Projects(projectStore, cards, repos, new StartRepo('/repo'));
  const toolServers = new FakeToolServers();
  const ports = new FakeTaskPorts();
  const attachmentFiles = new FakeAttachmentFiles();
  const attachments = new Attachments(attachmentFiles);
  const catalogs = new Catalogs(agents, templates);
  const briefs = new TaskBriefs(
    catalogs,
    new CardBackground(projectStore, attachmentFiles, store, new ProjectCatalogs(toolchains, services)),
    toolServers,
    ports,
  );
  const launcher = new TaskLauncher(policy, briefs, runner, session);
  const limits = new SchedulingSettings(2, 0.8, projectStore);
  const scheduler = new TaskScheduler(cards, log, launcher, limits);
  const reads = new BoardReads(store, limits);
  const watch = new TaskWatch(cards, log, new StuckSettings(5, 3), cost);
  const drafter = new FakeDrafter();
  const drafting = new LessonDrafting(cards, store, agents, drafter);
  const instructions = new FakeInstructions(agents);
  const schedules = new FakeSchedules();
  const chains = new ChainPicker(agents, templates, projects);
  const newCards = new NewCards(cards, chains, folders, projects);
  const tickets = new TicketCards(cards, chains, attachments, scheduler);
  const setup = new ProjectSetup(projects, cards, agents, new ProjectCatalogs(toolchains, services));
  const scheduleRunner = new ScheduleRunner(schedules, newCards, cards, scheduler);
  const issues = new FakeIssues();
  const jira = new FakeJira();
  const issueSources = new IssueSources(issues, jira, newCards, cards);
  const issueSync = new IssueSync(issueSources, projectStore, new IssueSyncSettings(5));
  return {
    ...{ store, log, clock, feed, runner, workspaces, publisher, cards, session, launcher, checkRunner, checks },
    ...{ agents, templates, policy, scheduler, reads, watch, drafter, drafting, instructions, folders },
    ...{
      schedules,
      newCards,
      scheduleRunner,
      issues,
      jira,
      issueSync,
      projectStore,
      repos,
      projects,
      toolServers,
      toolchains,
      services,
      serviceServers,
      serviceCleanup,
      taskServices,
      buildFolders,
      builds,
      ports,
      chains,
      attachmentFiles,
      attachments,
      tickets,
      setup,
    },
  };
}

/** Lets pending promise callbacks (the background task setup) run. */
export async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}
