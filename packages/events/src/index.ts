/**
 * Types shared by the Agent Board server (NestJS) and the board (Next.js).
 *
 * Terms follow GLOSSARY.md; transitions follow .claude/skills/task-model/SKILL.md.
 * Types only: this module must not contain runtime code.
 */

import type {
  Actor,
  AgentName,
  CardColumn,
  CardId,
  EventId,
  HandoffNote,
  IsoTimestamp,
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
}

/** A new card in Backlog, with its chain's first tasks. */
export interface CardCreated extends EventBase<'card.created', UserActor> {
  title: string;
  goal: string;
  /** Absolute path of the git repository the card's tasks work on. */
  repoPath: string;
  tasks: PlannedTask[];
}

/** Backlog → Ready. The user is ready for the chain to start. */
export interface CardMovedToReady extends CardTransition<'card.moved_to_ready', 'backlog', 'ready', UserActor> {}

/** Ready → Running. The chain's first task started. */
export interface CardStarted extends CardTransition<'card.started', 'ready', 'running', ServerActor> {
  firstTaskId: TaskId;
}

/** Why a card stopped for the user's review. */
export type ReviewRequestReason =
  /** The last task in the chain finished. */
  | { kind: 'chain_finished'; lastTaskId: TaskId }
  /** An agent made a plan edit; the edit's own event carries the details. */
  | { kind: 'plan_edit'; planEditEventId: EventId }
  /** An agent called `request_review`. */
  | { kind: 'agent_requested'; taskId: TaskId; agent: AgentName; reason: string }
  /** A task was interrupted, resumed once, and failed again. */
  | { kind: 'resume_failed'; taskId: TaskId }
  /** A task failed (limit reached, session error, incomplete handoff note); the user decides what next. */
  | { kind: 'task_failed'; taskId: TaskId };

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

/** Needs review → Running. The user approved a plan edit; the chain continues with it applied. */
export interface CardPlanEditApproved extends CardTransition<
  'card.plan_edit_approved',
  'needs_review',
  'running',
  UserActor
> {
  planEditEventId: EventId;
  comment?: string;
}

/** Needs review → Running. The user rejected; the comment goes to the last task's agent as input. */
export interface CardRejected extends CardTransition<'card.rejected', 'needs_review', 'running', UserActor> {
  comment: string;
  /** The task whose agent receives the comment. */
  returnedToTaskId: TaskId;
}

export type CardEvent =
  | CardCreated
  | CardMovedToReady
  | CardStarted
  | CardReviewRequested
  | CardApproved
  | CardPlanEditApproved
  | CardRejected;

// ---------------------------------------------------------------------------
// Task events
// ---------------------------------------------------------------------------

/** pending → running. Dependencies are done with complete handoff notes and a slot was free. */
export interface TaskStarted extends TaskTransition<'task.started', 'pending', 'running', ServerActor> {
  sessionId: string;
  worktreePath: string;
  branch: string;
}

/** running → done, with a complete handoff note. */
export interface TaskFinished extends TaskTransition<'task.finished', 'running', 'done', ServerActor> {
  handoffNote: HandoffNote;
}

/** running → interrupted. The server restarted mid-run. */
export interface TaskInterrupted extends TaskTransition<'task.interrupted', 'running', 'interrupted', ServerActor> {
  sessionId: string;
}

/** interrupted → running. The one resume, via `--resume <session-id>`. */
export interface TaskResumed extends TaskTransition<'task.resumed', 'interrupted', 'running', ServerActor> {
  sessionId: string;
}

/** running → failed, or interrupted → failed when the resume itself fails. */
export interface TaskFailed extends TaskTransition<'task.failed', 'running' | 'interrupted', 'failed', ServerActor> {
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

/** pending → cancelled. Only pending tasks can be cancelled, through the `cancel_task` plan edit. */
export interface TaskCancelled extends TaskTransition<'task.cancelled', 'pending', 'cancelled', AgentActor> {
  planEditEventId: EventId;
}

export type TaskEvent =
  TaskStarted | TaskFinished | TaskInterrupted | TaskResumed | TaskReopened | TaskFailed | TaskCancelled;

// ---------------------------------------------------------------------------
// Plan edits
// ---------------------------------------------------------------------------

/** A task to add to the chain, as an agent describes it. */
export interface NewTask {
  agent: AgentName;
  title: string;
  /** Tasks the new task depends on. */
  dependsOn: TaskId[];
}

/** One plan edit. Each carries a written reason and sends the card to Needs review. */
export type PlanEdit =
  | { kind: 'add_task'; task: NewTask; newTaskId: TaskId }
  | {
      kind: 'split_task';
      taskId: TaskId;
      into: { task: NewTask; newTaskId: TaskId }[];
    }
  /** Only pending tasks can be reordered. `order` is the new order of the given pending tasks. */
  | { kind: 'reorder'; order: TaskId[] }
  | { kind: 'cancel_task'; taskId: TaskId };

/** An agent changed its own card's chain. */
export interface PlanEdited extends EventBase<'chain.plan_edited', AgentActor> {
  edit: PlanEdit;
  reason: string;
}

export type ChainEvent = PlanEdited;

// ---------------------------------------------------------------------------
// All events
// ---------------------------------------------------------------------------

/** Every event in the log. Narrow on `type`. */
export type BoardEvent = CardEvent | TaskEvent | ChainEvent;

export type BoardEventType = BoardEvent['type'];

/** Look up an event's shape by its type, e.g. `EventOfType<"task.failed">`. */
export type EventOfType<T extends BoardEventType> = Extract<BoardEvent, { type: T }>;

export type * from './session.js';
export type * from './views.js';
