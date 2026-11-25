import type { BoardEvent, CheckpointRecord, CheckpointThen, HandoffNote } from '@agent-board/events';
import {
  DomainError,
  USER,
  replaceTask,
  taskStarted,
  withoutProposal,
  type Card,
  type Change,
  type EventContext,
  type Task,
  type Workspace,
} from './card.js';
import { applyProposal, proposedChain } from './plan.js';

/** What the user decided at a checkpoint, and where its work is kept. */
export interface CheckpointDecision extends CheckpointRecord {
  readonly note: string;
}

/**
 * The checkpoint the card waits at: the last task that ran is a finished checkpoint the user has not decided on,
 * and a task is left to run once any proposed plan edits apply. Otherwise the card waits for an ordinary review.
 */
export function atCheckpoint(card: Card): Task | undefined {
  return waiting(card)?.task;
}

/**
 * A finished checkpoint the card does not wait at: the last task that ran is a checkpoint the user has not decided on,
 * but its proposed plan edits leave no task to run, so the card waits for an ordinary review. Its work can still be
 * tried before the user approves.
 */
export function finishedCheckpoint(card: Card): Task | undefined {
  const last = undecidedCheckpoint(card);
  return last && !waiting(card) ? last : undefined;
}

/** The last task that ran, while the card is in Needs review, when it is a finished checkpoint not yet decided on. */
function undecidedCheckpoint(card: Card): Task | undefined {
  // A task waiting on answers to its questions comes first.
  if (card.column !== 'needs_review' || card.tasks.some((t) => t.status === 'asking')) return undefined;
  const last = [...card.tasks].reverse().find((t) => t.status === 'done' || t.status === 'failed');
  if (last?.status !== 'done' || last.checkpoint === undefined || last.checkpointPassed) return undefined;
  return last;
}

/** The checkpoint the card waits at, with the task passing it starts. */
function waiting(card: Card): { task: Task; next: Task } | undefined {
  const last = undecidedCheckpoint(card);
  if (!last) return undefined;
  const chain = card.proposal ? proposedChain(card) : card.tasks;
  const next = chain.find((t) => t.status === 'pending');
  return next ? { task: last, next } : undefined;
}

/** What the task after a checkpoint starts from. General work has no branch, so it always continues. */
export function checkpointThen(card: Card, task: Task): CheckpointThen | undefined {
  if (task.checkpoint === undefined) return undefined;
  return card.work.kind === 'general' ? 'continue' : task.checkpoint;
}

/**
 * The command a checkpoint task gave for trying its work: the `Try it:` line of its handoff note, run from the root of
 * its working folder. Nothing when the note has no such line.
 */
export function tryItCommand(note: HandoffNote | undefined): string | undefined {
  const found = /Try it\W*`([^`\n]+)`/i.exec(note?.done ?? '');
  const command = found?.[1]?.trim() ?? '';
  return command === '' ? undefined : command;
}

/** The position of the last checkpoint the user passed, or -1: send-backs never reach it or the tasks before it. */
export function wallIndex(card: Card): number {
  const passed = card.tasks.map((t) => t.checkpointPassed !== undefined);
  return passed.lastIndexOf(true);
}

/** The task passing the checkpoint starts: the first one left to run once any proposed plan edits apply. */
export function taskAfterCheckpoint(card: Card): Task {
  return requireCheckpoint(card, 'pass').next;
}

/** The note the user gives at a checkpoint, without surrounding space; it cannot be empty. */
export function checkpointNote(note: string | undefined): string {
  const trimmed = (note ?? '').trim();
  if (trimmed === '') throw new DomainError('A checkpoint needs a note saying what you decided');
  return trimmed;
}

/**
 * Needs review → Running: the user passes the checkpoint with a note. Any proposed plan edits apply, the checkpoint
 * task keeps the note and the record of its work, and the next task starts in `workspace`.
 */
export function passCheckpoint(
  card: Card,
  decision: CheckpointDecision,
  workspace: Workspace,
  ctx: EventContext,
): Change {
  const next = taskAfterCheckpoint(card);
  const { task, passed } = decided(card, 'pass', decision);
  const applied = card.proposal ? applyProposal(card, ctx) : { tasks: card.tasks, events: [] };
  const tasks = replaceTask(replaceTask(applied.tasks, task), { ...next, status: 'running', ...workspace });
  return {
    card: { ...withoutProposal(card), column: 'running', tasks },
    events: [
      ...applied.events,
      {
        id: ctx.nextId(),
        type: 'card.checkpoint_passed',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        from: 'needs_review',
        to: 'running',
        taskId: task.id,
        ...passed,
        appliedPlanEditEventIds: card.proposal?.edits.map((e) => e.eventId) ?? [],
        nextTaskId: next.id,
      },
      taskStarted(card.id, next, workspace, ctx),
    ],
  };
}

/**
 * Needs review → Done: the user stops at the checkpoint with a note. The checkpoint task keeps the note and the record
 * of its work, any proposal is dropped, and every task left to run is cancelled.
 */
export function stopAtCheckpoint(card: Card, decision: CheckpointDecision, ctx: EventContext): Change {
  const { task, passed } = decided(card, 'stop at', decision);
  const pending = card.tasks.filter((t) => t.status === 'pending');
  const stopEventId = ctx.nextId();
  const cancelled = pending.map((t): Task => ({ ...t, status: 'cancelled' }));
  const events: BoardEvent[] = [
    {
      id: stopEventId,
      type: 'card.stopped_at_checkpoint',
      at: ctx.at,
      cardId: card.id,
      actor: USER,
      from: 'needs_review',
      to: 'done',
      taskId: task.id,
      ...passed,
    },
    ...pending.map((t): BoardEvent => ({
      id: ctx.nextId(),
      type: 'task.cancelled',
      at: ctx.at,
      cardId: card.id,
      actor: USER,
      taskId: t.id,
      agent: t.agent,
      from: 'pending',
      to: 'cancelled',
      stopEventId,
    })),
  ];
  return {
    card: { ...withoutProposal(card), column: 'done', tasks: [task, ...cancelled].reduce(replaceTask, card.tasks) },
    events,
  };
}

function requireCheckpoint(card: Card, action: string): { task: Task; next: Task } {
  const found = waiting(card);
  if (!found) throw new DomainError(`Cannot ${action} a checkpoint on card ${card.id}: it does not wait at one`);
  return found;
}

/** The checkpoint task with the user's decision on it. */
function decided(card: Card, action: string, decision: CheckpointDecision): { task: Task; passed: CheckpointDecision } {
  const { task } = requireCheckpoint(card, action);
  const { recordBranch, recordUrl } = decision;
  const record = {
    ...(recordBranch === undefined ? {} : { recordBranch }),
    ...(recordUrl === undefined ? {} : { recordUrl }),
  };
  const passed = { note: checkpointNote(decision.note), ...record };
  return { task: { ...task, checkpointPassed: passed }, passed };
}
