/** Shapes the server's REST and live endpoints return to the board. */
import type {
  AgentName,
  CardColumn,
  CardWork,
  CardId,
  CheckpointDecided,
  CheckpointThen,
  HandoffNote,
  IsoTimestamp,
  IssueLink,
  LessonDraft,
  LessonId,
  LessonStatus,
  TaskFailureReason,
  TaskId,
  TaskStatus,
  Question,
  SuggestedReply,
  Attachment,
  CardAttachment,
  ProjectSettingsProposal,
  ReviewRequestReason,
} from './base.js';
import type { JiraProject, ProjectId } from './projects.js';
import type { SessionLineSummary } from './session.js';
import type { PreventionOriginView, PreventionView } from './prevention.js';
import type { SendBackDraft } from './send-back-draft.js';
import type { AutoView } from './auto.js';
import type { ProposedCard, TicketCardView } from './ticket-cards.js';
import type { SkippedToolServer } from './task-events.js';

/** One task of a card's chain, in the order the chain runs them. */
export interface ChainStepView {
  taskId: TaskId;
  agent: AgentName;
  status: TaskStatus;
  /** Why a failed task failed, such as `cost_limit`. */
  failure?: TaskFailureReason['kind'];
}

/** What updating a Done card's pull request from its base did, and the card after it. */
export interface BranchUpdateView {
  /** Merged in and pushed; nothing new on the base; or conflicts, which a new task on the card now resolves. */
  readonly outcome: 'updated' | 'up_to_date' | 'conflicts';
  readonly base: string;
  readonly card: CardSummaryView;
}

export interface CardSummaryView {
  id: CardId;
  title: string;
  column: CardColumn;
  /** Repo work or general work. */
  work: CardWork['kind'];
  /** The project the card belongs to; absent for general work with no project. */
  projectId?: ProjectId;
  chain: ChainStepView[];
  /** A badge for the tile: the card's task is paused, or looks stuck. */
  flag?: CardFlag;
}

export type CardFlag = 'paused' | 'looks_stuck';

/** A card on the board's list: its summary with what the board shows at a glance. */
export interface CardTileView extends CardSummaryView {
  /** What the card's sessions have cost so far, reruns included. */
  costUsd: number;
  /** The most the card's sessions may cost in all: its own limit once raised, else the server's default. */
  costLimitUsd: number;
  /** When anything last happened on the card: its newest event. */
  updatedAt: IsoTimestamp;
  /** How long the running or paused task has run, pauses left out. */
  runMs?: number;
  /** What the running task did last: its latest tool call, such as "Edit src/app.ts". */
  now?: string;
  /** The schedule, issue or webhook that made the card; absent for a card the user made. */
  origin?: CardOriginView;
  /** The card's place in the Ready queue, from 1, while it waits there. */
  queuePlace?: number;
  /** While it waits in Ready: its project has as many working cards (Running or Needs review) as its limit. */
  projectFull?: true;
  /** For a ticket card in Backlog: the titles of the cards it still waits on, in its list's order. */
  waitsOn?: string[];
  /** The server moved the card to Ready as it was made, because its project starts that kind of card at once. */
  startedByProject?: true;
  /** While the card waits in Needs review: why, in words, and who a rejection goes back to. */
  review?: CardReviewView;
  /** The draft pull request opened when the card was approved. */
  pullRequestUrl?: string;
  /** The user merged that pull request from the board. */
  pullRequestMerged?: true;
  /** When the user archived the card; only cards on the Archive page have it. */
  archivedAt?: IsoTimestamp;
  /** What Auto does with the card's stops. The board adds it from `GET /auto`; the server's card lists leave it out. */
  auto?: AutoView;
}

/**
 * Where a card the server made came from: "nightly-deps", "#5", "build-failed", a prevention key, or how many merged
 * cards a rule check card asks about ("2 merged").
 */
export interface CardOriginView {
  kind: 'schedule' | 'issue' | 'webhook' | 'prevention' | 'rules_check' | 'ticket';
  label: string;
}

/** Why a card waits for review. */
export interface CardReviewView {
  reason: ReviewRequestReason['kind'];
  /** One line: the last handoff note's "done", the failure, the proposed plan edit, or the blocking findings. */
  summary: string;
  rejectsTo?: AgentName;
  /** The card waits at a checkpoint: approving needs a note, and Stop here ends the card. */
  checkpoint?: CheckpointWaitView;
  /** A finished checkpoint the card does not wait at, because its plan edits leave nothing to run: its work to try. */
  tryOut?: TryOutView;
  /** A task failed in a way its agent can fix, so the user can ask it to without writing a comment. */
  fixable?: true;
  /** The questions the card waits on answers to, when it waits on a question round. */
  questions?: Question[];
  /** The replies the agent whose work is reviewed suggested in its handoff note, when it gave any. */
  replies?: SuggestedReply[];
  /** When the card waits on a failed task: the send-back comment the server is writing or wrote for it. */
  sendBackDraft?: SendBackDraft;
  /** When the card waits on blocking findings: each finding, and the send-back comment that carries them all. */
  blocking?: BlockingView;
  /** When the card waits on a strict review step's notes: each note, for the user to weigh. */
  notes?: ReviewNotesView;
  /** The project settings a setup card's last task proposed: approving applies them to the card's project. */
  settings?: ProjectSettingsProposal;
  /** The repo card's agents committed nothing, so approving it opens no pull request: it finishes without changes. */
  noChanges?: true;
}

/** The notes a review step at Strict stopped the card with. */
export interface ReviewNotesView {
  agent: AgentName;
  notes: string[];
}

/** Blocking findings a card waits on, and the comment a send-back for them sends: the one Auto sends. */
export interface BlockingView {
  agent: AgentName;
  findings: string[];
  comment: string;
}

/** A checkpoint the card waits at: whose work to try and where it is. */
export interface CheckpointWaitView {
  taskId: TaskId;
  /** The checkpoint task's worktree, or the card's folder for general work: where to run the work. */
  worktreePath: string;
  /** What the next task starts from once it is passed. */
  then: CheckpointThen;
  /** The task's command for trying its work, run from `worktreePath`, when its handoff note gave one. */
  tryIt?: string;
  /** Present when the task's agent changes no files, such as an architect: there is nothing to run, only options. */
  changesFiles?: false;
}

/**
 * A finished checkpoint's work the card does not wait at: its plan edits leave nothing to run, so the card waits for an
 * ordinary review, and approving opens the pull request without trying the work first.
 */
export interface TryOutView {
  taskId: TaskId;
  /** The checkpoint task's worktree, or the card's folder for general work: where to run the work. */
  worktreePath: string;
  /** The task's command for trying its work, run from `worktreePath`, when its handoff note gave one. */
  tryIt?: string;
  /** Present when the task's agent changes no files, such as an architect: there is nothing to run, only options. */
  changesFiles?: false;
}

/**
 * Why a running task looks stuck: no events for a while (`quiet`), or the same tool call over and over
 * (`looping`). It is only a flag; nothing stops the task.
 */
export type StuckReason = 'quiet' | 'looping';

/** One running or paused task on the Fleet page. */
export interface FleetTaskView {
  cardId: CardId;
  cardTitle: string;
  taskId: TaskId;
  agent: AgentName;
  status: 'running' | 'paused';
  /** A paused task the user asked to resume, waiting for a free slot. */
  resumeRequested?: true;
  /** How long the task has run, pauses left out. */
  runMs: number;
  /** The agent's messages so far, across all the task's sessions. */
  turns: number;
  /** What the card's finished sessions cost; a running session's cost is known only when it ends. */
  cardCostUsd: number;
  /** The most the card's sessions may cost in all. */
  cardCostLimitUsd: number;
  /** How long ago the task's last session line arrived, or its current run began if later. */
  quietMs: number;
  stuck?: StuckReason;
  taskTitle: string;
  /** Which task of the card's chain this is, counting from 1, and how many tasks the chain has. */
  step: number;
  steps: number;
  /** The task's latest tool call, such as "Edit src/app.ts". */
  now?: string;
  /** What the agent said last. */
  said?: string;
  /** The agent's limits; absent when its folder is gone. */
  timeLimitMinutes?: number;
  maxTurns?: number;
}

/**
 * A Ready card waiting to start, and what it waits for: a free slot, plan usage to drop, or one of its project's
 * working cards to finish, when the project limits them.
 */
export interface QueuedCardView {
  cardId: CardId;
  cardTitle: string;
  /** The agent of the task that starts first. */
  agent: AgentName;
  readyAt: IsoTimestamp;
  waitsFor: 'slot' | 'usage' | 'project';
}

/** Every running and paused task, the Ready cards in the order they start, and how full the board is. */
export interface FleetView {
  capacity: CapacityView;
  tasks: FleetTaskView[];
  queue: QueuedCardView[];
}

export interface TaskView {
  id: TaskId;
  agent: AgentName;
  title: string;
  status: TaskStatus;
  branch?: string;
  handoffNote?: HandoffNote;
  /**
   * The HTML prototype its `Try it` command opens, by its path on `branch`, which the board can open from the server:
   * for repo work whose agent changes files.
   */
  prototype?: string;
  failure?: TaskFailureReason;
  /** A paused task the user asked to resume, waiting for a free slot. */
  resumeRequested?: true;
  /** What an asking task's agent asked the user, each with the answer it recommends. */
  questions?: Question[];
  /** The card stops for the user's review after this task; what the next one starts from. */
  checkpoint?: CheckpointThen;
  /** What the user said at this checkpoint, and where its work is kept. */
  checkpointPassed?: CheckpointDecided;
  /** Tool servers its agent names that its latest session did not get, such as one the project has not ticked on. */
  skippedToolServers?: SkippedToolServer[];
}

/** One summary entry of a stored session line. `id` is unique and sorts in arrival order. */
export interface SessionLineView extends SessionLineSummary {
  id: string;
  taskId: TaskId;
  at: IsoTimestamp;
}

export interface CardDetailView extends CardSummaryView {
  goal: string;
  /** The git repository, for repo work. */
  repoPath?: string;
  /** The card's own folder, for general work: where its files go and where input files can be dropped. */
  folder?: string;
  /** The schedule that created the card. */
  schedule?: string;
  /** The GitHub issue the card was made from. */
  issue?: IssueLink;
  /** The webhook whose call created the card. */
  webhook?: string;
  /** The draft pull request the server opened when the user approved the card. */
  pullRequestUrl?: string;
  /** The user merged that pull request from the board. */
  pullRequestMerged?: true;
  tasks: TaskView[];
  /** Plan edits the last task proposed, waiting for the user's review. */
  proposal?: ProposalView;
  sessionLines: SessionLineView[];
  /** While the card waits for review: the agent a rejection would go back to. */
  rejectsTo?: AgentName;
  /** While the card waits for review: why, in one line. */
  review?: CardReviewView;
  /** The dollar estimate the card's sessions reported, summed. */
  costUsd: number;
  /** The most the card's sessions may cost in all: its own limit once raised, else the server's default. */
  costLimitUsd: number;
  /** Every file the user added to the card, in number order. */
  attachments: CardAttachment[];
  /** For a prevention card: the failed card and task it was made for. */
  prevention?: PreventionOriginView;
  /** For a card whose task failed: each failure analysis, with the cards it made and the ideas it dropped. */
  preventions?: PreventionView[];
  /** The cards the last task proposed, made when the user approves the card. */
  proposedCards?: ProposedCard[];
  /** The proposed cards are findings: every one made waits in Backlog until the user moves it. */
  proposedCardsWait?: true;
  /** For a ticket card: the card it was made from, and its number in that card's list. */
  ticket?: { cardId: CardId; title: string; number: number };
  /** For a ticket card: the cards that block it, and whether each is cleared yet. */
  blockedBy?: TicketCardView[];
  /** The ticket cards approving this card made, where they are now. */
  madeCards?: TicketCardView[];
}

/** Plan edits a task proposed, each described in words with the agent's reason. */
export interface ProposalView {
  taskId: TaskId;
  agent: AgentName;
  edits: { description: string; reason: string }[];
}

/** One chain template: the agents a new card's tasks get, in order. */
export interface TemplateView {
  name: string;
  summary: string;
  /** A task with `checkpoint` stops the card for the user when it is done; see `ChainStep`. */
  tasks: { agent: AgentName; title: string; checkpoint?: CheckpointThen }[];
}

/** One line of a card's trace: how the card got where it is, read from its events. */
export interface TraceEntryView {
  at: IsoTimestamp;
  /** The event type, such as "task.finished". */
  type: string;
  /** What happened, in words. */
  text: string;
  taskId?: TaskId;
  agent?: AgentName;
  /** For a task's run that ended: turns, minutes and the dollar estimate its session reported. */
  turns?: number;
  durationMs?: number;
  costUsd?: number;
  /** The files the user added with this event's text: the goal, a send-back comment or answers. */
  attachments?: Attachment[];
  /** The task's Claude Code session the event names; a fresh send-back names a new one. */
  sessionId?: string;
  /** For a send-back (`card.rejected`): the comment the work went back with. */
  comment?: string;
  /** For a send-back: Auto sent it, not the user. */
  auto?: boolean;
}

/** What the live endpoint pushes for one card. */
export type LiveItem =
  { type: 'session_lines'; lines: SessionLineView[] } | { type: 'card_changed'; column: CardColumn };

/** How many tasks run now, how many may, and whether plan usage holds new starts. */
export interface CapacityView {
  running: number;
  limit: number;
  fiveHourUtilization?: number;
  /** When the five-hour usage window resets. */
  fiveHourResetsAt?: IsoTimestamp;
  /** The share, 0 to 1, of the plan's weekly window used. It does not hold new starts. */
  sevenDayUtilization?: number;
  /** When the weekly usage window resets. */
  sevenDayResetsAt?: IsoTimestamp;
  /** The usage share, 0 to 1, at which new starts wait. */
  usageHold: number;
  /** New tasks wait in Ready until plan usage drops or the window resets. */
  heldForUsage: boolean;
}

/** A lesson the user asked for when rejecting a card. */
export interface LessonView {
  id: LessonId;
  agent: AgentName;
  cardId: CardId;
  cardTitle: string;
  comment: string;
  status: LessonStatus;
  requestedAt: IsoTimestamp;
  draft?: LessonDraft;
}

/** A file in a general-work card's folder, by its path inside the folder. */
export interface WorkFileView {
  path: string;
  size: number;
}

/** One file of a card's folder: its text, or why the board does not show it. */
export interface WorkFileContentView extends WorkFileView {
  text?: string;
  unshown?: 'binary' | 'too_large';
}

/** A card a schedule, webhook or issue made: when, where it is now, and whether a failed task holds it. */
export interface MadeCardView {
  cardId: CardId;
  title: string;
  /** When the card was made. */
  at: IsoTimestamp;
  column: CardColumn;
  /** A task of the card failed and the card waits for review because of it. */
  failed: boolean;
}

/** A schedule as the board lists it: what its cards get, and when it next makes one. */
export interface ScheduleView {
  name: string;
  /** Five-field cron time, in the server's time zone. */
  cron: string;
  title: string;
  goal: string;
  work: CardWork['kind'];
  /** The project its cards go to, by name, when its file names one. */
  project?: string;
  template?: string;
  agent?: string;
  /** The runs due in the next week, or else the next one within a year; empty when the cron time never comes. */
  nextRuns: IsoTimestamp[];
  /** The cards the schedule made, newest first. */
  cards: MadeCardView[];
  /** Why the schedule cannot run: its file cannot be read, its project is missing or archived, or its last run failed. */
  problem?: string;
}

/** An issue the sync did not make a card from, or whose comment failed, and why. */
export interface IssueProblemView {
  number: number;
  /** A Jira issue's key; absent for a GitHub issue. */
  key?: string;
  title: string;
  url: string;
  problem: string;
}

/** How a project's issue sync stands: whether it runs, when it last did, and issues it could not handle. */
export interface IssueSyncView {
  /** The project whose repo is read; absent on the one line that says nothing is synced. */
  project?: string;
  /** That project's id and its settings: whether the sync reads its issues, and the chain their cards take. */
  projectId?: ProjectId;
  on?: boolean;
  chain?: string;
  /** The Jira project followed instead of GitHub Issues. */
  jira?: JiraProject;
  /** "owner/name", or for Jira "SHOP on acme.atlassian.net"; absent when issues are not synced. */
  repo?: string;
  /** The project follows no tracker: its repo is not on GitHub and it picked no Jira project. */
  untracked?: true;
  /** Why issues are not synced, or why the last sync failed. */
  error?: string;
  lastSyncAt?: IsoTimestamp;
  /** How often it syncs; 0 when it is off. */
  everyMinutes: number;
  problems: IssueProblemView[];
  /** The cards made from issues, newest first. */
  cards: MadeCardView[];
}

/** A webhook as the board lists it: what its cards get, and anything stopping it. Only a secret the board keeps is shown. */
export interface WebhookView {
  name: string;
  title: string;
  goal: string;
  work: CardWork['kind'];
  /** The project its cards go to, by name, when its file names one. */
  project?: string;
  template?: string;
  agent?: string;
  /** The server environment variable holding its secret; absent when the board keeps the secret itself. */
  secretEnv?: string;
  /** The secret callers send, when the board keeps it; never shown for a secret in the server's environment. */
  secret?: string;
  /** The cards its calls made, newest first. */
  cards: MadeCardView[];
  /** Why the webhook refuses calls: its file cannot be read, its secret is not set, or its project is missing or archived. */
  problem?: string;
}
