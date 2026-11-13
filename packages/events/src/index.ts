/**
 * Types shared by the Agent Board server (NestJS) and the board (Next.js).
 *
 * Terms follow GLOSSARY.md; transitions follow .claude/skills/task-model/SKILL.md.
 * Types only: this module must not contain runtime code.
 */

// ---------------------------------------------------------------------------
// Columns, statuses, ids
// ---------------------------------------------------------------------------

/** A card's column on the board: Backlog, Ready, Running, Needs review, Done. */
export type CardColumn = "backlog" | "ready" | "running" | "needs_review" | "done";

/**
 * A task's status. Main path is pending → running → done;
 * interrupted, failed and cancelled sit beside it.
 */
export type TaskStatus =
  | "pending"
  | "running"
  | "done"
  | "interrupted"
  | "failed"
  | "cancelled";

export type CardId = string;
export type TaskId = string;
export type EventId = string;
/** The name of an agent folder under `agents/`, e.g. "builder" or "reviewer". */
export type AgentName = string;
/** ISO 8601 timestamp, e.g. "2026-11-13T09:30:00.000Z". */
export type IsoTimestamp = string;

/** Who caused an event. The user moves cards only from Backlog to Ready and through reviews. */
export type Actor =
  | { kind: "user" }
  | { kind: "server" }
  | { kind: "agent"; agent: AgentName; taskId: TaskId };

/** The note every task ends with. The next task cannot start until all four parts are present. */
export interface HandoffNote {
  done: string;
  found: string;
  left: string;
  risks: string;
}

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

type UserActor = Extract<Actor, { kind: "user" }>;
type ServerActor = Extract<Actor, { kind: "server" }>;
type AgentActor = Extract<Actor, { kind: "agent" }>;

// ---------------------------------------------------------------------------
// Card events
// ---------------------------------------------------------------------------

/** Backlog → Ready. The user is ready for the chain to start. */
export interface CardMovedToReady
  extends CardTransition<"card.moved_to_ready", "backlog", "ready", UserActor> {}

/** Ready → Running. The chain's first task started. */
export interface CardStarted
  extends CardTransition<"card.started", "ready", "running", ServerActor> {
  firstTaskId: TaskId;
}

/** Why a card stopped for the user's review. */
export type ReviewRequestReason =
  /** The last task in the chain finished. */
  | { kind: "chain_finished"; lastTaskId: TaskId }
  /** An agent made a plan edit; the edit's own event carries the details. */
  | { kind: "plan_edit"; planEditEventId: EventId }
  /** An agent called `request_review`. */
  | { kind: "agent_requested"; taskId: TaskId; agent: AgentName; reason: string }
  /** A task was interrupted, resumed once, and failed again. */
  | { kind: "resume_failed"; taskId: TaskId };

/** Running → Needs review. */
export interface CardReviewRequested
  extends CardTransition<"card.review_requested", "running", "needs_review", ServerActor> {
  reason: ReviewRequestReason;
}

/**
 * Needs review → Done. The user approved the card's work.
 * On GitHub repos the server pushed the branch and opened a draft pull request.
 */
export interface CardApproved
  extends CardTransition<"card.approved", "needs_review", "done", UserActor> {
  /** Present when the server opened a draft pull request. */
  pullRequestUrl?: string;
  comment?: string;
}

/** Needs review → Running. The user approved a plan edit; the chain continues with it applied. */
export interface CardPlanEditApproved
  extends CardTransition<"card.plan_edit_approved", "needs_review", "running", UserActor> {
  planEditEventId: EventId;
  comment?: string;
}

/** Needs review → Running. The user rejected; the comment goes to the last task's agent as input. */
export interface CardRejected
  extends CardTransition<"card.rejected", "needs_review", "running", UserActor> {
  comment: string;
  /** The task whose agent receives the comment. */
  returnedToTaskId: TaskId;
}

export type CardEvent =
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
export interface TaskStarted
  extends TaskTransition<"task.started", "pending", "running", ServerActor> {
  sessionId: string;
  worktreePath: string;
  branch: string;
}

/** running → done, with a complete handoff note. */
export interface TaskFinished
  extends TaskTransition<"task.finished", "running", "done", ServerActor> {
  handoffNote: HandoffNote;
}

/** running → interrupted. The server restarted mid-run. */
export interface TaskInterrupted
  extends TaskTransition<"task.interrupted", "running", "interrupted", ServerActor> {
  sessionId: string;
}

/** interrupted → running. The one resume, via `--resume <session-id>`. */
export interface TaskResumed
  extends TaskTransition<"task.resumed", "interrupted", "running", ServerActor> {
  sessionId: string;
}

/** Why a task failed. */
export type TaskFailureReason =
  | { kind: "turn_limit"; turns: number; limit: number }
  | { kind: "time_limit"; elapsedMs: number; limitMs: number }
  /** The task ended without all four parts of its handoff note. */
  | { kind: "handoff_note_incomplete"; missing: ReadonlyArray<keyof HandoffNote> }
  /** The resumed session failed again. */
  | { kind: "resume_failed"; message: string }
  /** The session exited with an error. */
  | { kind: "session_error"; message: string; exitCode?: number };

/** running → failed, or interrupted → failed when the resume itself fails. */
export interface TaskFailed
  extends TaskTransition<"task.failed", "running" | "interrupted", "failed", ServerActor> {
  reason: TaskFailureReason;
}

/** pending → cancelled. Only pending tasks can be cancelled, through the `cancel_task` plan edit. */
export interface TaskCancelled
  extends TaskTransition<"task.cancelled", "pending", "cancelled", AgentActor> {
  planEditEventId: EventId;
}

export type TaskEvent =
  | TaskStarted
  | TaskFinished
  | TaskInterrupted
  | TaskResumed
  | TaskFailed
  | TaskCancelled;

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
  | { kind: "add_task"; task: NewTask; newTaskId: TaskId }
  | {
      kind: "split_task";
      taskId: TaskId;
      into: Array<{ task: NewTask; newTaskId: TaskId }>;
    }
  /** Only pending tasks can be reordered. `order` is the new order of the given pending tasks. */
  | { kind: "reorder"; order: TaskId[] }
  | { kind: "cancel_task"; taskId: TaskId };

/** An agent changed its own card's chain. */
export interface PlanEdited extends EventBase<"chain.plan_edited", AgentActor> {
  edit: PlanEdit;
  reason: string;
}

export type ChainEvent = PlanEdited;

// ---------------------------------------------------------------------------
// All events
// ---------------------------------------------------------------------------

/** Every event in the log. Narrow on `type`. */
export type BoardEvent = CardEvent | TaskEvent | ChainEvent;

export type BoardEventType = BoardEvent["type"];

/** Look up an event's shape by its type, e.g. `EventOfType<"task.failed">`. */
export type EventOfType<T extends BoardEventType> = Extract<BoardEvent, { type: T }>;
