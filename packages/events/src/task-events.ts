/** Events that change a task's status. Types only. */

import type { CardId, EventId, HandoffNote, Question, TaskFailureReason, TaskStatus } from './base.js';
import type { AgentActor, ServerActor, TaskTransition, UserActor } from './envelope.js';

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
 * interrupted, paused or asking → running, via `--resume <session-id>`. An interrupted task gets this once; a paused
 * one gets it when the user asked to resume it and a slot is free; an asking one when the user answered.
 */
export interface TaskResumed extends TaskTransition<
  'task.resumed',
  'interrupted' | 'paused' | 'asking',
  'running',
  ServerActor
> {
  sessionId: string;
  /**
   * The paused task was held for a slot when the card restarted, not paused by the user: `launch` when it starts its
   * first session now, `resume` when it continues its own, `fresh` when a send-back starts it in a fresh session.
   */
  held?: 'launch' | 'resume' | 'fresh';
}

/** running → paused. The user stopped the session to continue it later; its slot is free meanwhile. */
export interface TaskPaused extends TaskTransition<'task.paused', 'running', 'paused', UserActor> {
  sessionId: string;
  /** How long the task has run in all, so its time limit counts only time actually running. */
  ranMs: number;
}

/** paused → paused. The user asked to continue the task; it resumes ahead of Ready cards once a slot is free. */
export interface TaskResumeRequested extends TaskTransition<'task.resume_requested', 'paused', 'paused', UserActor> {}

/**
 * running → paused, in the same change that set the task running. Every slot was taken, or plan usage held new
 * starts, when the user (or Auto) restarted the card: it waits for a slot ahead of Ready cards, like a resume.
 */
export interface TaskHeld extends TaskTransition<'task.held', 'running', 'paused', ServerActor> {
  sessionId: string;
}

/**
 * running → paused. Every slot was taken when a card in To merge reopened with a conflict task, so the server paused
 * this task, the least far through its chain, to give the conflict task its slot. It resumes in its own session ahead
 * of held tasks and Ready cards once a slot frees.
 */
export interface TaskBumped extends TaskTransition<'task.bumped', 'running', 'paused', ServerActor> {
  sessionId: string;
  /** How long the task has run in all, so its time limit counts only time actually running. */
  ranMs: number;
  /** The card whose conflict task took the slot. */
  byCardId: CardId;
}

/** running, paused or asking → failed. The user stopped the task for good; the card goes to Needs review. */
export interface TaskKilled extends TaskTransition<
  'task.killed',
  'running' | 'paused' | 'asking',
  'failed',
  UserActor
> {}

/**
 * running → asking. The agent ended its message with questions for the user instead of a handoff note; the task
 * waits on the answers, and the card goes to Needs review.
 */
export interface TaskAsked extends TaskTransition<'task.asked', 'running', 'asking', AgentActor> {
  sessionId: string;
  questions: Question[];
  /** How long the task has run in all, so its time limit counts only time actually running. */
  ranMs: number;
}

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
 * Why a send-back starts its task in a fresh session instead of resuming the old one: other tasks ran after it (a
 * checker's or reviewer's findings, say), its session was already sent back often, or its last run cost a lot.
 */
export type FreshSessionReason = 'later_work' | 'sent_back_often' | 'costly_run';

/**
 * done or failed → running. The user rejected the card; the task's agent continues in the same session, with the
 * comment as its input, or, when `fresh` is set, starts a fresh session (`sessionId`) in the same worktree and branch
 * with a short brief: the goal, its last handoff note, the comment and its commits on the branch.
 */
export interface TaskReopened extends TaskTransition<'task.reopened', 'done' | 'failed', 'running', UserActor> {
  /** The session the task works in now: its old one, or the fresh one when `fresh` is set. */
  sessionId: string;
  comment: string;
  /** Why the task started a fresh session; absent when it resumed its old one. */
  fresh?: FreshSessionReason;
  /** The session the task left, when it started a fresh one. */
  previousSessionId?: string;
}

/**
 * done or failed → pending. A task after the one a rejection went back to runs again, from the start,
 * once the reworked task finishes. Its earlier run stays in the log.
 */
export interface TaskRequeued extends TaskTransition<'task.requeued', 'done' | 'failed', 'pending', UserActor> {
  /** The rejected card's `card.rejected` event. */
  rejectionEventId: EventId;
}

/**
 * pending → cancelled. Only pending tasks are cancelled: by an approved `cancel_task` plan edit, by Stop here, or by
 * Discard.
 */
export interface TaskCancelled extends TaskTransition<'task.cancelled', 'pending', 'cancelled', UserActor> {
  /** The `cancel_task` edit's event; absent when the card was stopped at a checkpoint. */
  planEditEventId?: EventId;
  /** The `card.stopped_at_checkpoint` event, when that cancelled it. */
  stopEventId?: EventId;
  /** The `card.discarded` event, when that cancelled it. */
  discardEventId?: EventId;
}

/** A tool server an agent names that its session did not get, and why: "not on for this project". */
export interface SkippedToolServer {
  name: string;
  reason: string;
}

/**
 * running → running. A session of the task is about to start or resume: the tool servers it got, and those its agent
 * names that it did not get because the card's project has not ticked them on. Recorded when they change.
 */
export interface TaskToolServersPicked extends TaskTransition<
  'task.tool_servers_picked',
  'running',
  'running',
  ServerActor
> {
  got: string[];
  skipped: SkippedToolServer[];
}

/**
 * running → running. The task's session ended and the task would finish: the server starts the project's check
 * outside the sandbox, in the task's worktree, once the checks of other tasks ahead of it have run.
 */
export interface TaskCheckStarted extends TaskTransition<'task.check_started', 'running', 'running', ServerActor> {
  command: string;
}

/**
 * running → running, saved with the change that ends the task. What the project's check did: a check that failed or
 * timed out is a blocking finding in the task's handoff note.
 */
export interface TaskCheckRan extends TaskTransition<'task.check_ran', 'running', 'running', ServerActor> {
  command: string;
  passed: boolean;
  /** The command's exit code; null when it was stopped, as when it ran out of time. */
  exitCode: number | null;
  /** It ran longer than the project's time limit and was stopped. */
  timedOut?: true;
  durationMs: number;
  /** The last lines of what it printed, standard output and error together. */
  output: string;
}

/**
 * The task's status stays as it is: running, or stopped if the user stopped it while the service was being made.
 * Before the task's worktree is set up, the server dropped what the task kept on one of its project's services and
 * made it afresh: for MySQL its own database and user, for Redis its key prefix. Recorded even for a stopped task,
 * since the database exists all the same. Never the password.
 */
export interface TaskServiceCreated extends TaskTransition<
  'task.service_created',
  TaskStatus,
  TaskStatus,
  ServerActor
> {
  /** The service's file name, such as `mysql`. */
  service: string;
  /** The task's database, user and key prefix: `task_` and 16 hex digits of its id. */
  name: string;
  host: string;
  port: number;
}

/**
 * The task's status stays as it is. The task's worktree is gone, so the server deleted what the task kept on one of its
 * project's services: after an approve, a stop at a checkpoint or a discard, or at start when a crash left it behind.
 */
export interface TaskServiceDropped extends TaskTransition<
  'task.service_dropped',
  TaskStatus,
  TaskStatus,
  ServerActor
> {
  service: string;
  name: string;
  host: string;
  port: number;
}

/** As `task.service_dropped`, but the drop failed, so what the task kept there may still exist. */
export interface TaskServiceDropFailed extends TaskTransition<
  'task.service_drop_failed',
  TaskStatus,
  TaskStatus,
  ServerActor
> {
  service: string;
  name: string;
  host: string;
  port: number;
  /** The drop command's exit code; absent when it never ran or was stopped. */
  exitCode?: number;
  /** The first line the command printed, with the admin login masked, or why it never ran. */
  error: string;
}

export type TaskEvent =
  | TaskStarted
  | TaskFinished
  | TaskInterrupted
  | TaskResumed
  | TaskPaused
  | TaskResumeRequested
  | TaskHeld
  | TaskBumped
  | TaskKilled
  | TaskReopened
  | TaskFixRequested
  | TaskAsked
  | TaskRequeued
  | TaskFailed
  | TaskToolServersPicked
  | TaskCheckStarted
  | TaskCheckRan
  | TaskServiceCreated
  | TaskServiceDropped
  | TaskServiceDropFailed
  | TaskCancelled;
