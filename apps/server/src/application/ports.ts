// Ports: what the application needs from the outside world. Infrastructure implements them.
// Abstract classes rather than interfaces, so each one is also Nest's injection token.
import type { ToolServer } from './tool-server-ports.js';
import type { ToolchainAccess } from './toolchain-ports.js';
export { Workspaces, type WorktreeSpec } from './workspace-ports.js';
import type {
  Attachment,
  BoardEvent,
  CardId,
  ChainStep,
  CheckpointThen,
  ProjectEvent,
  ProjectId,
  CardWork,
  IsoTimestamp,
  JiraProject,
  LiveItem,
  PullRequestView,
  ScheduleFields,
  SessionLineSummary,
  SessionLineView,
  TaskId,
  AgentEvent,
  TemplateEvent,
  BackupEvent,
  TriggerEvent,
  TriggerFields,
  WorkFileContentView,
  WorkFileView,
} from '@agent-board/events';
import type { ChecksState } from '../domain/auto.js';
import type { Card, Change, FailureAnalysis, Lesson } from '../domain/card.js';
import type { NewAgent } from '../domain/new-agent.js';
import type { FileLimits, LimitsChange, SavedLimits } from '../domain/limits.js';
import type { Project, ProjectChange } from '../domain/project.js';
import type { PlanUsage } from '../domain/scheduling.js';
import type { SessionExit } from '../domain/task-outcome.js';

export abstract class CardStore {
  abstract get(id: CardId): Card | undefined;
  abstract list(): Card[];
  /** Writes the card's new state and appends its events in one transaction. */
  abstract save(change: Change): void;
  /** Every event of the card, in the order they were appended. */
  abstract history(id: CardId): BoardEvent[];
  /** Every lesson, oldest first. */
  abstract lessons(): Lesson[];
  /** Saves several changes, each as `save` would, all in one transaction: every one is written, or none. */
  abstract saveAll(changes: readonly Change[]): void;
  /** Every failure analysis, oldest first. */
  abstract analyses(): FailureAnalysis[];
}

export abstract class ProjectStore {
  abstract get(id: ProjectId): Project | undefined;
  /** Every project, in the order they were made. */
  abstract list(): Project[];
  /** Writes the project's new state and appends its event in one transaction. */
  abstract save(change: ProjectChange): void;
  /** Every event of the project, in the order they were appended. */
  abstract history(id: ProjectId): ProjectEvent[];
}

export abstract class RepoCheck {
  /** Why the folder cannot be a project's, such as "Not a git repository"; nothing when it can. */
  abstract problem(folder: string): Promise<string | undefined>;
}

export interface SessionLineInput {
  readonly cardId: CardId;
  readonly taskId: TaskId;
  readonly at: IsoTimestamp;
  readonly raw: string;
  readonly summaries: readonly SessionLineSummary[];
}

export abstract class SessionLog {
  /** Stores one raw line with its summaries and returns them as views. */
  abstract append(input: SessionLineInput): SessionLineView[];
  abstract listForCard(cardId: CardId): SessionLineView[];
  /** The last `result` entry the task's session reported, if any. */
  abstract lastResult(taskId: TaskId): SessionLineSummary | undefined;
  /** The plan usage the most recent session reported, if any has. */
  abstract latestUsage(): PlanUsage | undefined;
  /** The card's `result` entries, one per finished session, with the task they belong to: what its sessions cost. */
  abstract resultsForCard(cardId: CardId): SessionLineView[];
}

export abstract class Clock {
  abstract now(): IsoTimestamp;
}

export abstract class IdGenerator {
  /** A new UUID. */
  abstract next(): string;
}

export interface PublishInput {
  readonly repoPath: string;
  readonly branch: string;
  readonly title: string;
  readonly body: string;
  /** The pull request the card opened already, when approved before: the branch is pushed to it, none is opened. */
  readonly pullRequestUrl?: string;
}

/** Git refused to push a branch; the message keeps only git's last lines, not the output of any hook. */
export class PushFailedError extends Error {
  override readonly name = 'PushFailedError';
  constructor(branch: string, reason: string) {
    super(`Could not push ${branch}: ${reason}`);
  }
}

/** GitHub would not merge a pull request, such as for failing checks or conflicts; the message says why. */
export class MergeRefusedError extends Error {
  override readonly name = 'MergeRefusedError';
  constructor(pullRequestUrl: string, reason: string) {
    super(`GitHub did not merge ${pullRequestUrl}: ${reason}`);
  }
}

/** git or gh could not do what the server asked, such as fetching from GitHub; the message says why. */
export class GitHubError extends Error {
  override readonly name = 'GitHubError';
}

/** A pull request as GitHub sees it now, with the branch it comes from and its checks. */
export interface PullRequestStatus extends Omit<PullRequestView, 'url'> {
  /** The branch on GitHub the pull request comes from. */
  readonly head: string;
  /** Its checks on GitHub, added up: all passed (or none), one still running, or one failed. */
  readonly checks: ChecksState;
}

/** What updating a pull request's branch from its base did. */
export interface BranchUpdate {
  readonly base: string;
  /** Merged in and pushed; nothing to merge; or git could not merge it cleanly, so nothing was pushed. */
  readonly outcome: 'updated' | 'up_to_date' | 'conflicts';
}

/** What a merged pull request changed: the paths of its files, as GitHub lists them (at most 100). */
export interface MergedPullRequest {
  readonly files: readonly string[];
}

export interface PullRequestRef {
  readonly repoPath: string;
  readonly pullRequestUrl: string;
}

export abstract class Publisher {
  /** Pushes the branch and opens a draft pull request, when the repo is on GitHub. */
  abstract publish(input: PublishInput): Promise<{ pullRequestUrl?: string }>;
  /**
   * Marks the pull request ready, squash-merges it into its base and deletes its branch. A pull request merged already
   * counts as merged; anything else GitHub refuses throws `MergeRefusedError`.
   */
  abstract merge(input: PullRequestRef): Promise<MergedPullRequest>;
  /** The pull request's state, whether it can merge, and its base and head branches. */
  abstract status(input: PullRequestRef): Promise<PullRequestStatus>;
  /**
   * Merges the pull request's base, fresh from GitHub, into `branch` and pushes it to the pull request. When git
   * cannot merge it cleanly, nothing changes and the outcome says so.
   */
  abstract update(input: PullRequestRef & { readonly branch: string }): Promise<BranchUpdate>;
  /** Pushes a checkpoint's branch as a record, with no pull request, when the repo is on GitHub: its link, if so. */
  abstract keep(input: { readonly repoPath: string; readonly branch: string }): Promise<{ recordUrl?: string }>;
}

export interface RunSpec {
  readonly cardId: CardId;
  readonly taskId: TaskId;
  /** The task's agent: its tools, model and limits shape the session. */
  readonly profile: AgentProfile;
  readonly sessionId: string;
  /** Where the session runs: the task's worktree, or for general work the card's folder. */
  readonly worktreePath: string;
  /** General work runs outside git, and may write anywhere in its folder. */
  readonly work: CardWork['kind'];
  readonly prompt: string;
  /** Continue the existing session (`--resume`) instead of starting it. */
  readonly resume: boolean;
  /** How long the task already ran before a pause; the session gets the rest of the agent's time limit. */
  readonly usedMs?: number;
  /** The tool servers the session gets, beside Claude Code's built-in tools. */
  readonly servers?: readonly ToolServer[];
  /** The task's own port, for the servers that are told it. */
  readonly port?: number;
  /** What the project's toolchains let the session use: folders, websites and variables. */
  readonly toolchain?: ToolchainAccess;
}

export interface RunListener {
  onLine(raw: string): void;
  onExit(exit: SessionExit): void;
}

export abstract class TaskRunner {
  abstract start(spec: RunSpec, listener: RunListener): void;
  /**
   * Stops the task's session, with the tools it started, without reporting its exit: the caller records why it
   * stopped. Resolves once it has exited, true if it was running.
   */
  abstract stop(taskId: TaskId): Promise<boolean>;
  /**
   * Gives the task's running session a new time limit, counted as before over the task's running time. Nothing
   * when it has no session running.
   */
  abstract retime(taskId: TaskId, timeLimitMinutes: number): void;
}

export abstract class LiveFeed {
  abstract publish(cardId: CardId, item: LiveItem): void;
  /** Returns a function that ends the subscription. */
  abstract subscribe(cardId: CardId, listener: (item: LiveItem) => void): () => void;
}

/** One agent as its folder defines it: what it is told, what it may use, and any limits its agent.json sets. */
export interface AgentFile {
  readonly name: string;
  readonly role: string;
  readonly tools: readonly string[];
  /** The Claude model; Claude Code's default when absent. */
  readonly model?: string;
  /** The tool servers the agent's sessions get, by name; none for most agents. */
  readonly mcp: readonly string[];
  /** The skills its sessions get, kept in `<folder>/skills/<name>/`; absent for an agent without any. */
  readonly skills?: { readonly folder: string; readonly names: readonly string[] };
  readonly limits: FileLimits;
  /**
   * Set when its tasks are told how to propose cards, which approving their card makes: true for tickets, which start
   * when nothing blocks them, or "findings", at most five that all wait in Backlog. Absent for most agents.
   */
  readonly makesCards?: true | 'findings';
  /**
   * Set when the card stops for the user after this agent's tasks by default, and how the next task starts: a task
   * added for it in the composer, the chain editor or a plan edit gets this checkpoint. Absent for most agents.
   */
  readonly checkpoint?: CheckpointThen;
  /** Set when its tasks report findings, sorted at the card's review strictness. Absent for most agents. */
  readonly reviews?: true;
}

/** One agent with the limits its tasks run with now: its own settings, its file, or the defaults. */
export interface AgentProfile extends Omit<AgentFile, 'limits'> {
  readonly maxTurns: number;
  readonly timeLimitMinutes: number;
  /** The most one run of its tasks may cost, in US dollars; no limit when absent. */
  readonly taskCostUsd?: number;
}

/** The agents' folders. */
export abstract class AgentFiles {
  /** Every agent, by name. */
  abstract list(): Promise<AgentFile[]>;
  /** One agent; rejects with `UnknownAgentError` when there is none by that name. */
  abstract file(agent: string): Promise<AgentFile>;
}

/** The limits the user saved on the Settings page. */
export abstract class LimitStore {
  abstract saved(): SavedLimits;
  /** Writes the scope's new limits and appends their event, in one transaction. */
  abstract save(change: LimitsChange): void;
}

/** No agent has this name. */
export class UnknownAgentError extends Error {
  override readonly name = 'UnknownAgentError';
  constructor(readonly agent: string) {
    super(`There is no agent named ${agent}`);
  }
}

export abstract class AgentCatalog {
  /** Every agent, by name. */
  abstract list(): Promise<AgentProfile[]>;
  /** One agent; rejects with `UnknownAgentError` when there is none by that name. */
  abstract profile(agent: string): Promise<AgentProfile>;
}

/** Makes new agent folders. Existing agents change only by hand, or by an accepted lesson. */
export abstract class AgentFolders {
  /** Writes `agents/<name>/` whole: role.md, agent.json and the skill; refuses a folder that exists. */
  abstract create(agent: NewAgent): Promise<void>;
}

/** A port of the task's own, for an app it starts: the same one each time the task's session runs. */
export abstract class TaskPorts {
  abstract portFor(taskId: TaskId): Promise<number>;
}

/** One chain template: the tasks a new card gets, in the order they run. */
export interface Template {
  readonly name: string;
  /** What the template is for, in a line. */
  readonly summary: string;
  readonly tasks: readonly ChainStep[];
  /** Its cards set up their project: the last task proposes the project's settings, which approving applies. */
  readonly setsUpProject?: true;
}

/** No template has this name. */
export class UnknownTemplateError extends Error {
  override readonly name = 'UnknownTemplateError';
  constructor(readonly template: string) {
    super(`There is no template named ${template}`);
  }
}

export abstract class TemplateCatalog {
  /** Every template, by name. */
  abstract list(): Promise<Template[]>;
  /** One template; rejects with `UnknownTemplateError` when there is none by that name. */
  abstract template(name: string): Promise<Template>;
  /** Writes a new template's file; rejects when one by that name is already there. Never changes one. */
  abstract create(template: Template): Promise<void>;
}

/** A schedule: when it runs, and the card each run makes. */
export interface Schedule {
  readonly name: string;
  /** Five-field cron time, in the server's time zone. */
  readonly cron: string;
  readonly card: CardSpec;
}

/** What a card made by a schedule or a webhook takes, from its file. */
export interface CardSpec {
  readonly title: string;
  readonly goal: string;
  readonly work: CardWork;
  /** The name of the project the card goes to; without one, repo work goes to the project for its repo. */
  readonly project?: string;
  readonly template?: string;
  readonly agent?: string;
}

/** One file under `schedules/`: the schedule it holds, or why it cannot be read. */
export type ScheduleFile =
  { readonly name: string; readonly schedule: Schedule } | { readonly name: string; readonly problem: string };

export abstract class ScheduleCatalog {
  /** Every schedule file, by name. */
  abstract list(): Promise<ScheduleFile[]>;
  /** Writes `schedules/<name>.json`, refusing fields the reader would reject. */
  abstract save(name: string, fields: ScheduleFields): Promise<void>;
  abstract remove(name: string): Promise<void>;
}

/** A webhook: the card each call makes, and the secret a caller must send. */
export interface Webhook {
  readonly name: string;
  /** The environment variable that holds the secret; without one, the board keeps the secret itself. */
  readonly secretEnv?: string;
  readonly secret: string;
  readonly card: CardSpec;
}

/** One file under `webhooks/`: the webhook it holds, or why it cannot be used. */
export type WebhookFile =
  { readonly name: string; readonly webhook: Webhook } | { readonly name: string; readonly problem: string };

export abstract class WebhookCatalog {
  /** Every webhook file, by name. */
  abstract list(): Promise<WebhookFile[]>;
  /**
   * Writes `webhooks/<name>.json`, refusing fields the reader would reject. A file that names `secretEnv` keeps
   * naming it, unless another is given, or `null`, which leaves the secret to the board as for any other webhook.
   */
  abstract save(name: string, fields: TriggerFields, secretEnv?: string | null): Promise<void>;
  /** Deletes the file and any secret the board kept for it. */
  abstract remove(name: string): Promise<void>;
  /** The environment variable the webhook's file names for its secret, if it names one. */
  abstract secretEnv(name: string): Promise<string | undefined>;
  /** Makes and keeps a new secret for the webhook, in place of any old one, and returns it. */
  abstract makeSecret(name: string): Promise<string>;
  /** Keeps the given secret for the webhook, in place of any old one: a restore brings back the other Mac's. */
  abstract keepSecret(name: string, secret: string): Promise<void>;
}

/** The record of the user's changes to schedule, webhook and agent files, and of backups, beside the card events. */
export abstract class TriggerLog {
  abstract append(event: TriggerEvent | AgentEvent | TemplateEvent | BackupEvent): void;
}

/** An open GitHub issue, or a Jira issue not Done, carrying the `agent-board` label. */
export interface TrackedIssue {
  /** The issue's number, or the number in a Jira issue's key. */
  readonly number: number;
  /** A Jira issue's key, such as "SHOP-12"; absent for a GitHub issue. */
  readonly key?: string;
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly labels: readonly string[];
  /** The login of the GitHub account that opened the issue; absent for a Jira issue, or a deleted account. */
  readonly author?: string;
}

/** The folder's repo has no GitHub `origin`, so it has no issues to sync. */
export class NotOnGitHubError extends Error {
  constructor(folder: string) {
    super(`${folder} has no GitHub origin`);
    this.name = 'NotOnGitHubError';
  }
}

/** GitHub Issues on the repo in a project's folder; every call names the folder. */
export abstract class IssueTracker {
  /**
   * Which repo, such as "owner/name". Rejects with NotOnGitHubError when its origin is not on GitHub, and with the
   * reason when `gh` cannot reach it.
   */
  abstract repo(folder: string): Promise<string>;
  /** Every open issue with the `agent-board` label. */
  abstract labelled(folder: string): Promise<TrackedIssue[]>;
  /** Whether an issue is open, and its labels now. */
  abstract state(folder: string, issue: number): Promise<{ open: boolean; labels: string[] }>;
  /** Whether the account that last added the `agent-board` label has write access to the repo. */
  abstract labelledByWriter(folder: string, issue: number): Promise<boolean>;
  /** Whether the GitHub account, by login, has write access to the repo. */
  abstract canWrite(folder: string, login: string): Promise<boolean>;
  /** Comments on the issue, and returns the comment's link. */
  abstract comment(folder: string, issue: number, body: string): Promise<string>;
}

/**
 * Issues in a Jira Cloud project, through the token the board was given. The board reads issues and only ever adds
 * a comment; it never changes an issue's status. Every call names the project and its site.
 */
export abstract class JiraTracker {
  /** How the project's issues are read, such as "SHOP on acme.atlassian.net"; it rejects when they cannot be. */
  abstract describe(project: JiraProject): Promise<string>;
  /** Every issue with the `agent-board` label that is not Done. */
  abstract labelled(project: JiraProject): Promise<TrackedIssue[]>;
  /** Whether an issue is not Done yet, and its labels now. */
  abstract state(project: JiraProject, key: string): Promise<{ open: boolean; labels: string[] }>;
  /** Whether the account the token belongs to is the one that last added the `agent-board` label. */
  abstract labelledByMe(project: JiraProject, key: string): Promise<boolean>;
  /** Whether the account the token belongs to created the issue and is the only one that changed its summary or description. */
  abstract writtenByMe(project: JiraProject, key: string): Promise<boolean>;
  /** Comments on the issue, and returns the comment's link. */
  abstract comment(project: JiraProject, key: string, body: string): Promise<string>;
}

/**
 * The instructions in each agent's role.md. Only accepting a lesson writes them; the agent catalog reads them
 * for sessions. Both throw UnknownAgentError for an agent that does not exist.
 */
export abstract class AgentInstructions {
  abstract read(agent: string): Promise<string>;
  abstract write(agent: string, role: string): Promise<void>;
}

/** The folders general-work cards work in: one per card, kept after the card is done. */
export abstract class WorkFolders {
  abstract pathFor(cardId: string): string;
  /** Creates the card's folder if it is missing, and returns its path. */
  abstract create(cardId: string): Promise<string>;
  /** Whether the card's folder holds a REPORT.md with something in it. */
  abstract hasReport(cardId: string): Promise<boolean>;
  /** Every file in the card's folder, by path inside it, in path order. Links are left out. */
  abstract list(cardId: string): Promise<WorkFileView[]>;
  /** One file of the card's folder, by its path inside it. Throws `WorkFileNotFoundError` for any other path. */
  abstract read(cardId: string, path: string): Promise<WorkFileContentView>;
}

/** A file the user sends with a message: its number, name and media type, and its contents, whose length is its size. */
export interface NewAttachment extends Omit<Attachment, 'size'> {
  readonly bytes: Uint8Array;
}

/** Where a card's attachments are kept, one folder per card, outside every worktree. Nothing is ever deleted. */
export abstract class AttachmentFiles {
  /** The card's attachment folder; agents may read it but not write it. */
  abstract folder(cardId: CardId): string;
  /** Writes each file into the card's folder under its kept name. */
  abstract save(cardId: CardId, files: readonly NewAttachment[]): Promise<void>;
  /** One attachment's contents. */
  abstract read(cardId: CardId, attachment: Attachment): Promise<Uint8Array>;
}

/** The path names no file inside the card's folder. */
export class WorkFileNotFoundError extends Error {
  override readonly name = 'WorkFileNotFoundError';
  constructor(path: string) {
    super(`No file ${path} in the card's folder`);
  }
}
