/** Projects: the named repos the board's cards work on. Types only. */

import type { AgentName, CardColumn, CardId, EventId, IsoTimestamp, Strictness, TaskId } from './base.js';

export type ProjectId = string;

/** The project's name, description and folder: what the user sets on the Projects page. */
export interface ProjectFields {
  name: string;
  /** Background for the agents: added to every task's prompt on the project's cards. May be empty. */
  description: string;
  /** Absolute path of the project's git repository. */
  folder: string;
}

/** What the GitHub issues sync does on the project's repo: whether it reads issues, and the chain their cards take. */
export interface ProjectIssueSettings {
  on: boolean;
  /** A template or an agent, used when no `agent-board:<name>` label picks one. */
  chain: string;
  /** The Jira project the project follows instead of its repo's GitHub Issues; absent to follow GitHub. */
  jira?: JiraProject;
}

/** A project in Jira Cloud: its site, such as "acme.atlassian.net", and its key, such as "SHOP". */
export interface JiraProject {
  site: string;
  key: string;
}

/** Fields every project event carries. The user makes and changes projects; the server makes the first one. */
interface ProjectEventBase<TType extends string> {
  id: EventId;
  type: TType;
  at: IsoTimestamp;
  projectId: ProjectId;
  actor: { kind: 'user' } | { kind: 'server' };
}

/** A new project. The server makes the first one, from the repo it was started with. */
export interface ProjectCreated extends ProjectEventBase<'project.created'>, ProjectFields {}

/** The user changed a project. A new folder applies to new cards; cards already made keep theirs. */
export interface ProjectEdited extends ProjectEventBase<'project.edited'>, ProjectFields {}

/** The user archived a project: it leaves the new-card form and the board's filter; its cards stay. */
export type ProjectArchived = ProjectEventBase<'project.archived'>;

/** The user brought an archived project back. */
export type ProjectRestored = ProjectEventBase<'project.restored'>;

/** The user turned the project's issue sync on or off, or picked the chain its issue cards take. */
export interface ProjectIssuesSet extends ProjectEventBase<'project.issues_set'> {
  issues: ProjectIssueSettings;
}

/**
 * The user ticked the project's tool servers on the Projects page: the per-project servers (`"perProject": true` in
 * `tools/<name>.json`) its cards' tasks get. Board-wide servers are always on and never listed here.
 */
export interface ProjectToolServersSet extends ProjectEventBase<'project.tool_servers_set'> {
  toolServers: string[];
}

/**
 * The user turned the project's toolchains on or off on the Projects page (`toolchains/<name>.json`): the language
 * tools its cards' agents may use. `buildPerTask` gives each task its own build folder instead of the toolchain's
 * shared one.
 */
export interface ProjectToolchainsSet extends ProjectEventBase<'project.toolchains_set'> {
  toolchains: string[];
  buildPerTask: boolean;
}

/** The user ticked the project's services on the Projects page (`services/<name>.json`), such as MySQL. */
export interface ProjectServicesSet extends ProjectEventBase<'project.services_set'> {
  services: string[];
}

/**
 * The user picked the project's colour on the Projects page, `#rrggbb`, or `null` to go back to the colour the board
 * works out from the project's id. The colour marks the project's cards and its place in the sidebar.
 */
export interface ProjectColorSet extends ProjectEventBase<'project.color_set'> {
  color: string | null;
}

/**
 * A kind of card that lands in a project's Backlog: the user's own (from New card or the Board MCP), an issue card, an
 * auditor's finding, a prevention card, or the rule check card.
 */
export type BacklogCardKind = 'own' | 'issue' | 'finding' | 'prevention' | 'rules_check';

/**
 * The user picked which kinds of new card the project moves from Backlog to Ready as soon as they are made, on the
 * Projects page; none turns it off. Cards already in Backlog stay there.
 */
export interface ProjectReadyAtOnceSet extends ProjectEventBase<'project.ready_at_once_set'> {
  readyAtOnce: BacklogCardKind[];
}

/**
 * The user set how many of the project's cards may be working at once on the Projects page: cards in Running or
 * Needs review. A Ready card of a full project waits there. `null` takes the limit off.
 */
export interface ProjectLimitSet extends ProjectEventBase<'project.limit_set'> {
  limit: number | null;
}

/**
 * The command the server runs, outside the sandbox, in a task's worktree after the task commits, such as
 * `npm run test:e2e`, and how many minutes it may take.
 */
export interface ProjectCheck {
  command: string;
  timeoutMinutes: number;
}

/**
 * The user set the project's check on the Projects page: a command the server runs outside the sandbox after each
 * of its repo tasks that commits, because some tests, such as Chromium's on macOS, cannot run inside it. A failed
 * check is a blocking finding on the task. `null` takes the check off.
 */
export interface ProjectCheckSet extends ProjectEventBase<'project.check_set'> {
  check: ProjectCheck | null;
}

/**
 * An old event, no longer recorded: the user ticked or cleared "Run one card at a time" on the Projects page. The
 * working cards limit (`project.limit_set`) replaced it; a project that had it on was given a limit of 1.
 */
export interface ProjectOneAtATimeSet extends ProjectEventBase<'project.one_at_a_time_set'> {
  oneAtATime: boolean;
}

/** A review agent every repo card in the project gets after its work, with its own strictness when it has one. */
export interface ReviewStep {
  agent: AgentName;
  strictness?: Strictness;
}

/** What the project's cards get after their work: its review steps, in order, and how hard they hold a card. */
export interface ProjectReview {
  steps: ReviewStep[];
  strictness: Strictness;
}

/**
 * The user set the project's review steps and strictness on the Projects page. New cards take them when they are
 * made; cards already made keep theirs.
 */
export interface ProjectReviewSet extends ProjectEventBase<'project.review_set'> {
  review: ProjectReview;
}

/** A task branch the user deleted, with the commit it pointed at: `git branch <name> <sha>` brings it back. */
export interface DeletedBranch {
  name: string;
  sha: string;
}

/**
 * The user deleted task branches on the Projects page: the server ran `git branch -D` on each, locally only. Their
 * worktrees, remote branches and pull requests are untouched.
 */
export interface ProjectBranchesDeleted extends ProjectEventBase<'project.branches_deleted'> {
  branches: DeletedBranch[];
}

/**
 * After a card's worktrees were removed, the server deleted the project's own builds from a toolchain's shared build
 * folder, such as Rust's `~/.cache/cargo-target`: builds a removed worktree's path made, which no task uses again.
 * Other projects' builds and the downloaded crates' stay.
 */
export interface ProjectBuildFolderCleaned extends ProjectEventBase<'project.build_folder_cleaned'> {
  /** The toolchain whose build folder it was, such as `rust`. */
  toolchain: string;
  /** The shared build folder, absolute. */
  folder: string;
  /** The card whose approval or stop at a checkpoint started the cleanup. */
  cardId: CardId;
  files: number;
  bytes: number;
  /** Why the cleanup stopped partway; what it freed until then is counted above. */
  error?: string;
}

export type ProjectEvent =
  | ProjectCreated
  | ProjectEdited
  | ProjectArchived
  | ProjectRestored
  | ProjectIssuesSet
  | ProjectToolServersSet
  | ProjectToolchainsSet
  | ProjectServicesSet
  | ProjectReviewSet
  | ProjectColorSet
  | ProjectReadyAtOnceSet
  | ProjectLimitSet
  | ProjectCheckSet
  | ProjectOneAtATimeSet
  | ProjectBranchesDeleted
  | ProjectBuildFolderCleaned;

/** A project as the board shows it. */
export interface ProjectView extends ProjectFields {
  id: ProjectId;
  archived: boolean;
  issues: ProjectIssueSettings;
  /** The per-project tool servers ticked on, by name; a name whose file is gone or is no longer per-project stays until the next save. */
  toolServers: string[];
  /** The toolchains turned on, by name; a name whose file is gone stays until the next save. */
  toolchains: string[];
  /** Each task builds in its own folder instead of the toolchain's shared one. */
  buildPerTask: boolean;
  /** The services ticked, by name; a name whose file is gone stays until the next save. */
  services: string[];
  /** The review steps and strictness its new repo cards take. */
  review: ProjectReview;
  /** The kinds of new card the project moves to Ready as soon as they are made; empty while it leaves them in Backlog. */
  readyAtOnce: BacklogCardKind[];
  /** The colour the user picked, `#rrggbb`; absent while the board works one out from the id. */
  color?: string;
  /** How many of its cards may be working at once (Running or Needs review); absent for no limit. */
  limit?: number;
  /** The command the server runs outside the sandbox after each task that commits; absent for none. */
  check?: ProjectCheck;
  /** How many cards the project has, Done included. */
  cards: number;
  /** How many of them are open: not Done. */
  openCards: number;
}

/** One file in `tools/`, as the Projects page's picker lists it. */
export interface ToolServerView {
  name: string;
  /** Off until a project ticks it on; a board-wide server is always on. */
  perProject: boolean;
  /** Reached at a URL rather than run on this machine. */
  remote?: true;
  /** Why the file cannot be used. */
  problem?: string;
}

/** One file in `toolchains/`, as the Projects page's picker lists it. */
export interface ToolchainView {
  name: string;
  /** What the toolchain is for, from its file. */
  description?: string;
  /** Why the file cannot be used. */
  problem?: string;
}

/** One file in `services/`, as the Projects page's picker lists it. Never its admin login. */
export interface ServiceView {
  name: string;
  /** What the service is, from its file. */
  description?: string;
  /** Why the file cannot be used. */
  problem?: string;
}

/** Whether a task branch can go: safe to delete, check first (its work may be nowhere else), or keep. */
export type BranchStatus = 'safe' | 'check' | 'keep';

/**
 * Where else a branch's work exists: in the card's merged pull request, on origin, in the base by patch id, or in a
 * later task's branch of the same card.
 */
export type BranchPlace = 'merged_pr' | 'origin' | 'in_base' | 'later_branch';

/** One `task/<taskId>` branch in a project's repo, with what the server says of deleting it. */
export interface BranchView {
  name: string;
  taskId: TaskId;
  /** The card whose task made the branch; absent when no card in the database has it. */
  card?: { id: CardId; title: string; column: CardColumn; away?: 'archived' | 'deleted' };
  /** The agent of that task. */
  agent?: AgentName;
  /** When the branch's last commit was made. */
  lastCommitAt: IsoTimestamp;
  places: BranchPlace[];
  status: BranchStatus;
  /** Why, in words, such as "Every commit is already in main". */
  reason: string;
}

/** A project's task branches, and how much of its `.git` they take. */
export interface ProjectBranchesView {
  projectId: ProjectId;
  /** The branch work is compared with, such as "main". */
  base: string;
  /** What the objects only task branches hold take on disk. */
  branchesBytes: number;
  /** What the whole `.git` object store takes. */
  gitBytes: number;
  branches: BranchView[];
}

/** What deleting branches did: each one deleted, with its tip. */
export interface BranchesDeletedView {
  deleted: DeletedBranch[];
}
