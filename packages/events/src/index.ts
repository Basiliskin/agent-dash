/**
 * Types shared by the Agent Board server (NestJS) and the board (Next.js).
 *
 * Terms follow GLOSSARY.md; transitions follow .claude/skills/task-model/SKILL.md.
 * Types only: this module must not contain runtime code.
 */

import type { ProjectId } from './projects.js';
import type {
  Actor,
  AgentName,
  CardColumn,
  CardId,
  CheckpointRecord,
  CheckpointThen,
  EventId,
  HandoffNote,
  IsoTimestamp,
  IssueLink,
  LessonDraft,
  LessonId,
  LessonStatus,
  TaskFailureReason,
  TaskId,
  TaskStatus,
} from './base.js';

export type * from './base.js';

// ---------------------------------------------------------------------------
// Event envelope
// ---------------------------------------------------------------------------

/** Fields every event carries. `type` is the discriminant. */
interface EventBase<TType extends string, TActor extends Actor> {
  id: EventId;
  type: TType;
  at: IsoTimestamp;
  cardId: CardId;
  actor: TActor;
}

/** A card moving from one column to another. */
interface CardTransition<
  TType extends string,
  TFrom extends CardColumn,
  TTo extends CardColumn,
  TActor extends Actor,
> extends EventBase<TType, TActor> {
  from: TFrom;
  to: TTo;
}

/** A task changing status. */
interface TaskTransition<
  TType extends string,
  TFrom extends TaskStatus,
  TTo extends TaskStatus,
  TActor extends Actor,
> extends EventBase<TType, TActor> {
  taskId: TaskId;
  agent: AgentName;
  from: TFrom;
  to: TTo;
}

type UserActor = Extract<Actor, { kind: 'user' }>;
type ServerActor = Extract<Actor, { kind: 'server' }>;
type AgentActor = Extract<Actor, { kind: 'agent' }>;

// ---------------------------------------------------------------------------
// Card events
// ---------------------------------------------------------------------------

/** A task as it is first added to a card's chain. */
export interface PlannedTask {
  taskId: TaskId;
  agent: AgentName;
  title: string;
  /** The card stops for the user's review after this task, although tasks remain. */
  checkpoint?: CheckpointThen;
}

/** Which run of a schedule made a card: the schedule's name and the time the run was due. */
export interface ScheduledRun {
  schedule: string;
  dueAt: IsoTimestamp;
}

/** Which call of a webhook made a card: the webhook's name and when it was called. */
export interface WebhookCall {
  webhook: string;
  calledAt: IsoTimestamp;
}

/**
 * A new card in Backlog, with its chain's first tasks. The server creates it when a schedule's run is due, a
 * labelled GitHub issue appears or a webhook is called.
 */
export interface CardCreated extends EventBase<'card.created', UserActor | ServerActor> {
  title: string;
  goal: string;
  /** Absolute path of the git repository the card's tasks work on; absent for general work. */
  repoPath?: string;
  /** The project the card belongs to: always for repo work, by choice for general work. */
  projectId?: ProjectId;
  /** The chain template the tasks came from; absent for a card with one chosen agent. */
  template?: string;
  tasks: PlannedTask[];
  /** The schedule run that created the card; absent for a card the user created. */
  scheduledRun?: ScheduledRun;
  /** The GitHub issue the card was made from; absent for a card the user or a schedule created. */
  issue?: IssueLink;
  /** The webhook call that created the card. */
  webhookCall?: WebhookCall;
}

/** Backlog → Ready. The user is ready for the chain to start, or a schedule's or webhook's card is. */
export interface CardMovedToReady extends CardTransition<
  'card.moved_to_ready',
  'backlog',
  'ready',
  UserActor | ServerActor
> {}

/** A schedule's run was due while this card, its previous one, was not Done, so no new card was made. */
export interface CardScheduleSkipped extends EventBase<'card.schedule_skipped', ServerActor>, ScheduledRun {}

/** A webhook was called while this card, its previous one, was not Done, so no new card was made. */
export interface CardWebhookSkipped extends EventBase<'card.webhook_skipped', ServerActor>, WebhookCall {}

/** The issue behind a card in Backlog changed its title or text, so the card's title and goal follow it. */
export interface CardIssueChanged extends EventBase<'card.issue_changed', ServerActor> {
  title: string;
  goal: string;
}

/** The issue behind the card was closed or lost the `agent-board` label. Recorded once; the card stays where it is. */
export interface CardIssueLeft extends EventBase<'card.issue_left', ServerActor> {
  reason: 'closed' | 'unlabelled';
}

/** The server commented on the card's issue with the pull request, after the user approved the card. */
export interface CardIssueCommented extends EventBase<'card.issue_commented', ServerActor> {
  commentUrl: string;
}

/** Ready → Running. The chain's first task started. */
export interface CardStarted extends CardTransition<'card.started', 'ready', 'running', ServerActor> {
  firstTaskId: TaskId;
}

/** Why a card stopped for the user's review. */
export type ReviewRequestReason =
  /** The last task in the chain finished. */
  | { kind: 'chain_finished'; lastTaskId: TaskId }
  /** A task finished proposing plan edits; each edit's own event carries the details. */
  | { kind: 'plan_edit'; taskId: TaskId; planEditEventIds: EventId[] }
  /** A task was interrupted, resumed once, and failed again. */
  | { kind: 'resume_failed'; taskId: TaskId }
  /** A task failed (limit reached, session error, incomplete handoff note); the user decides what next. */
  | { kind: 'task_failed'; taskId: TaskId }
  /** A checkpoint's task finished, and tasks remain: the user tries the work before the chain goes on. */
  | { kind: 'checkpoint'; taskId: TaskId };

/** Running → Needs review. */
export interface CardReviewRequested extends CardTransition<
  'card.review_requested',
  'running',
  'needs_review',
  ServerActor
> {
  reason: ReviewRequestReason;
}

/**
 * Needs review → Done. The user approved the card's work.
 * On GitHub repos the server pushed the branch and opened a draft pull request.
 */
export interface CardApproved extends CardTransition<'card.approved', 'needs_review', 'done', UserActor> {
  /** Present when the server opened a draft pull request. */
  pullRequestUrl?: string;
  comment?: string;
}

/**
 * Needs review → Running. The user approved a card that still has tasks to run: the chain continues
 * with the next task, after applying the plan edits the last task proposed, if any.
 */
export interface CardChainContinued extends CardTransition<
  'card.chain_continued',
  'needs_review',
  'running',
  UserActor
> {
  /** The proposal events whose edits were applied. */
  appliedPlanEditEventIds: EventId[];
  nextTaskId: TaskId;
}

/**
 * Needs review → Running. The user approved at a checkpoint with a note saying what they decided; any proposed
 * plan edits apply, the checkpoint's branch is kept as a record, and the next task starts.
 */
export interface CardCheckpointPassed
  extends CardTransition<'card.checkpoint_passed', 'needs_review', 'running', UserActor>, CheckpointRecord {
  taskId: TaskId;
  note: string;
  appliedPlanEditEventIds: EventId[];
  nextTaskId: TaskId;
}

/**
 * Needs review → Done. The user stopped the card at a checkpoint with a note: the checkpoint's branch is kept as a
 * record and the remaining tasks are cancelled.
 */
export interface CardStoppedAtCheckpoint
  extends CardTransition<'card.stopped_at_checkpoint', 'needs_review', 'done', UserActor>, CheckpointRecord {
  taskId: TaskId;
  note: string;
}

/**
 * Needs review → Running. The user rejected; the comment goes to one task's agent as input:
 * the task that proposed plan edits or failed, or else the last task that can change files.
 */
export interface CardRejected extends CardTransition<'card.rejected', 'needs_review', 'running', UserActor> {
  comment: string;
  /** The task whose agent receives the comment. */
  returnedToTaskId: TaskId;
}

/**
 * A card made before projects existed joined the project for its repo. The server does this once, at the start
 * after projects arrived.
 */
export interface CardProjectAssigned extends EventBase<'card.project_assigned', ServerActor> {
  projectId: ProjectId;
}

/**
 * The user let this card spend more than it may now: its own limit replaces the server's default. Allowed until the
 * card is Done, and only upwards.
 */
export interface CardCostLimitRaised extends EventBase<'card.cost_limit_raised', UserActor> {
  /** The limit before, in US dollars: the card's own, or the server's default. */
  fromUsd: number;
  toUsd: number;
}

/**
 * The user merged a Done card's pull request from the board: the server marked the draft ready, squash-merged it into
 * the default branch and deleted its branch. GitHub refusing (failing checks, conflicts) records nothing.
 */
export interface CardPullRequestMerged extends EventBase<'card.pull_request_merged', UserActor> {
  pullRequestUrl: string;
}

/**
 * The user updated a Done card's pull request from its base branch, and git merged it in cleanly: the server
 * committed the merge on the pull request's branch and pushed it.
 */
export interface CardBranchUpdated extends EventBase<'card.branch_updated', UserActor> {
  pullRequestUrl: string;
  /** The branch merged in, such as "main". */
  base: string;
}

/**
 * Done → Running. The user updated a Done card's pull request from its base branch and git could not merge it
 * cleanly: a new task, the last one, merges the base in and resolves the conflicts. Approving the card again
 * pushes its work to the same pull request.
 */
export interface CardReopenedForConflicts extends CardTransition<
  'card.reopened_for_conflicts',
  'done',
  'running',
  UserActor
> {
  pullRequestUrl: string;
  base: string;
  /** The task added to resolve the conflicts. */
  addedTaskId: TaskId;
  agent: AgentName;
  title: string;
}

export type CardEvent =
  | CardCreated
  | CardPullRequestMerged
  | CardBranchUpdated
  | CardReopenedForConflicts
  | CardProjectAssigned
  | CardCostLimitRaised
  | CardMovedToReady
  | CardScheduleSkipped
  | CardWebhookSkipped
  | CardIssueChanged
  | CardIssueLeft
  | CardIssueCommented
  | CardStarted
  | CardReviewRequested
  | CardApproved
  | CardChainContinued
  | CardCheckpointPassed
  | CardStoppedAtCheckpoint
  | CardRejected;

// ---------------------------------------------------------------------------
// Task events
// ---------------------------------------------------------------------------

/** pending → running. Dependencies are done with complete handoff notes and a slot was free. */
export interface TaskStarted extends TaskTransition<'task.started', 'pending', 'running', ServerActor> {
  sessionId: string;
  /** Where the task works: its worktree, or for general work the card's folder. */
  worktreePath: string;
  /** The task's branch; absent for general work, which has no git. */
  branch?: string;
}

/** running → done, with a complete handoff note. */
export interface TaskFinished extends TaskTransition<'task.finished', 'running', 'done', ServerActor> {
  handoffNote: HandoffNote;
}

/** running → interrupted. The server restarted mid-run. */
export interface TaskInterrupted extends TaskTransition<'task.interrupted', 'running', 'interrupted', ServerActor> {
  sessionId: string;
}

/**
 * interrupted or paused → running, via `--resume <session-id>`. An interrupted task gets this once; a paused
 * one gets it when the user asked to resume it and a slot is free.
 */
export interface TaskResumed extends TaskTransition<'task.resumed', 'interrupted' | 'paused', 'running', ServerActor> {
  sessionId: string;
}

/** running → paused. The user stopped the session to continue it later; its slot is free meanwhile. */
export interface TaskPaused extends TaskTransition<'task.paused', 'running', 'paused', UserActor> {
  sessionId: string;
  /** How long the task has run in all, so its time limit counts only time actually running. */
  ranMs: number;
}

/** paused → paused. The user asked to continue the task; it resumes ahead of Ready cards once a slot is free. */
export interface TaskResumeRequested extends TaskTransition<'task.resume_requested', 'paused', 'paused', UserActor> {}

/** running or paused → failed. The user stopped the task for good; the card goes to Needs review. */
export interface TaskKilled extends TaskTransition<'task.killed', 'running' | 'paused', 'failed', UserActor> {}

/** running → failed, or interrupted → failed when the resume itself fails. */
export interface TaskFailed extends TaskTransition<'task.failed', 'running' | 'interrupted', 'failed', ServerActor> {
  reason: TaskFailureReason;
}

/**
 * running → running. The task's final message failed in a way its agent can fix, such as plan edits the board
 * could not read; the server sends the reason back into the same session instead of failing the task. Once per run.
 */
export interface TaskFixRequested extends TaskTransition<'task.fix_requested', 'running', 'running', ServerActor> {
  sessionId: string;
  reason: TaskFailureReason;
}

/**
 * done or failed → running. The user rejected the card; the task's agent continues
 * in the same session, with the comment as its input.
 */
export interface TaskReopened extends TaskTransition<'task.reopened', 'done' | 'failed', 'running', UserActor> {
  sessionId: string;
  comment: string;
}

/**
 * done or failed → pending. A task after the one a rejection went back to runs again, from the start,
 * once the reworked task finishes. Its earlier run stays in the log.
 */
export interface TaskRequeued extends TaskTransition<'task.requeued', 'done' | 'failed', 'pending', UserActor> {
  /** The rejected card's `card.rejected` event. */
  rejectionEventId: EventId;
}

/** pending → cancelled. Only pending tasks are cancelled: by an approved `cancel_task` plan edit, or by Stop here. */
export interface TaskCancelled extends TaskTransition<'task.cancelled', 'pending', 'cancelled', UserActor> {
  /** The `cancel_task` edit's event; absent when the card was stopped at a checkpoint. */
  planEditEventId?: EventId;
  /** The `card.stopped_at_checkpoint` event, when that cancelled it. */
  stopEventId?: EventId;
}

export type TaskEvent =
  | TaskStarted
  | TaskFinished
  | TaskInterrupted
  | TaskResumed
  | TaskPaused
  | TaskResumeRequested
  | TaskKilled
  | TaskReopened
  | TaskFixRequested
  | TaskRequeued
  | TaskFailed
  | TaskCancelled;

// ---------------------------------------------------------------------------
// Plan edits
// ---------------------------------------------------------------------------

/** A task to add to the chain, as an agent describes it. Its title says what the task should do. */
export interface NewTask {
  agent: AgentName;
  title: string;
}

/** A step of a new card's chain, as a template plans it. */
export interface ChainStep extends NewTask {
  checkpoint?: CheckpointThen;
}

/**
 * One plan edit. The chain runs its tasks in order, so a new task goes right after `after`, or at the
 * end without it. Only pending tasks can be split, reordered or cancelled.
 */
export type PlanEdit =
  | { kind: 'add_task'; task: NewTask; newTaskId: TaskId; after?: TaskId }
  | { kind: 'split_task'; taskId: TaskId; into: { task: NewTask; newTaskId: TaskId }[] }
  /** `order` is the new order of all the chain's pending tasks. */
  | { kind: 'reorder'; order: TaskId[] }
  | { kind: 'cancel_task'; taskId: TaskId };

/**
 * An agent proposed a change to its own card's chain, with a reason. The card stops for review;
 * the edit applies only when the user approves (`card.chain_continued`).
 */
export interface PlanEditProposed extends EventBase<'chain.plan_edit_proposed', AgentActor> {
  edit: PlanEdit;
  reason: string;
}

export type ChainEvent = PlanEditProposed;

// ---------------------------------------------------------------------------
// Lesson events, filed under the card the lesson came from
// ---------------------------------------------------------------------------

/** The user rejected the card and asked for a lesson for the agent the comment went back to. */
export interface LessonRequested extends EventBase<'lesson.requested', UserActor> {
  lessonId: LessonId;
  /** The task the rejection reopened; the lesson is for its agent. */
  taskId: TaskId;
  agent: AgentName;
  comment: string;
}

/** The drafting session answered: a proposed change, or no lesson beyond this card. */
export interface LessonDrafted extends EventBase<'lesson.drafted', ServerActor> {
  lessonId: LessonId;
  agent: AgentName;
  outcome: Exclude<LessonDraft['kind'], 'failed'>;
  /** The lesson, or why there is none. */
  why: string;
  costUsd: number;
}

/** The drafting session failed or its answer could not be read. */
export interface LessonDraftFailed extends EventBase<'lesson.draft_failed', ServerActor> {
  lessonId: LessonId;
  agent: AgentName;
  message: string;
}

/** The user accepted a proposed change: the agent's role.md now reads `after`. */
export interface LessonAccepted extends EventBase<'lesson.accepted', UserActor> {
  lessonId: LessonId;
  agent: AgentName;
  before: string;
  after: string;
}

/** The user set a lesson aside: discarded a proposal, or dismissed "no change" or a failed draft. */
export interface LessonDiscarded extends EventBase<'lesson.discarded', UserActor> {
  lessonId: LessonId;
  agent: AgentName;
  from: Extract<LessonStatus, 'proposed' | 'no_change' | 'draft_failed'>;
}

/** The user asked for the lesson to be drafted again, against the agent's current role.md. */
export interface LessonRedraftRequested extends EventBase<'lesson.redraft_requested', UserActor> {
  lessonId: LessonId;
  agent: AgentName;
}

export type LessonEvent =
  LessonRequested | LessonDrafted | LessonDraftFailed | LessonAccepted | LessonDiscarded | LessonRedraftRequested;

// ---------------------------------------------------------------------------
// All events
// ---------------------------------------------------------------------------

/** Every event in the log. Narrow on `type`. */
export type BoardEvent = CardEvent | TaskEvent | ChainEvent | LessonEvent;

export type BoardEventType = BoardEvent['type'];

/** Look up an event's shape by its type, e.g. `EventOfType<"task.failed">`. */
export type EventOfType<T extends BoardEventType> = Extract<BoardEvent, { type: T }>;

export type * from './projects.js';
export type * from './session.js';
export type * from './views.js';
