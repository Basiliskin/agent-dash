import type { BoardEvent, CardId, IsoTimestamp, TaskId } from '@agent-board/events';
import {
  DomainError,
  SERVER,
  USER,
  replaceTask,
  requireColumn,
  reviewRequested,
  runningTask,
  type Card,
  type Change,
  type EventContext,
  type HeldStart,
  type Task,
} from './card.js';
import { askingTask, killAskingTask } from './questions.js';
import { workedTask, type WorkedTask } from './review.js';

// The user's controls over a task while its card is Running: pause it, resume it, or kill it.

/** The card's task that is running or paused: a chain has at most one. */
export function activeTask(card: Card): Task | undefined {
  return card.tasks.find((t) => t.status === 'running' || t.status === 'paused');
}

function taskIn(card: Card, status: 'running' | 'paused', action: string): WorkedTask {
  requireColumn(card, 'running', action);
  const task = activeTask(card);
  if (task?.status !== status) throw new DomainError(`Cannot ${action} card ${card.id}: no task is ${status}`);
  return workedTask(task);
}

/** The task without its place in the resume queue. */
function unqueued(task: Task): Task {
  const rest: { -readonly [K in keyof Task]: Task[K] } = { ...task };
  delete rest.resumeRequestedAt;
  delete rest.heldStart;
  delete rest.bumped;
  return rest;
}

/**
 * The change that restarts a card, with its running task held instead: paused and waiting to resume ahead of Ready
 * cards, keeping how to start it once a slot frees.
 */
export function holdForSlot(change: Change, start: HeldStart, ctx: EventContext): Change {
  const { card } = change;
  const task = workedTask(runningTask(card));
  const held: Task = { ...task, status: 'paused', resumeRequestedAt: ctx.at, heldStart: start };
  return {
    card: { ...card, tasks: replaceTask(card.tasks, held) },
    events: [
      ...change.events,
      {
        ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: SERVER, taskId: task.id, agent: task.agent },
        ...{ type: 'task.held', from: 'running', to: 'paused', sessionId: task.sessionId },
      },
    ],
  };
}

/** How long the task's current run has lasted at `now`: since its last start, resume or reopening. */
export function currentRunMs(events: readonly BoardEvent[], taskId: TaskId, now: IsoTimestamp): number {
  const starts = new Set(['task.started', 'task.resumed', 'task.reopened']);
  const since = [...events].reverse().find((e) => starts.has(e.type) && 'taskId' in e && e.taskId === taskId)?.at;
  return since === undefined ? 0 : Date.parse(now) - Date.parse(since);
}

/** running → paused. `runMs` is how long the current run lasted; the task's total keeps growing across pauses. */
export function pauseTask(card: Card, runMs: number, ctx: EventContext): Change {
  const task = taskIn(card, 'running', 'pause');
  const ranMs = (task.ranMs ?? 0) + Math.max(0, runMs);
  const paused: Task = { ...task, status: 'paused', ranMs };
  const { id: taskId, agent, sessionId } = task;
  return {
    card: { ...card, tasks: replaceTask(card.tasks, paused) },
    events: [
      {
        ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: USER, taskId, agent },
        ...{ type: 'task.paused', from: 'running', to: 'paused', sessionId, ranMs },
      },
    ],
  };
}

/**
 * running → paused by the server, to give the slot to card `byCardId`'s conflict task. The task is queued to resume in
 * its own session at once, ahead of held tasks and Ready cards, so it goes on as soon as a slot frees.
 */
export function bumpTask(card: Card, runMs: number, byCardId: CardId, ctx: EventContext): Change {
  const task = taskIn(card, 'running', 'bump');
  const ranMs = (task.ranMs ?? 0) + Math.max(0, runMs);
  const bumped: Task = { ...task, status: 'paused', ranMs, resumeRequestedAt: ctx.at, bumped: true };
  const { id: taskId, agent, sessionId } = task;
  return {
    card: { ...card, tasks: replaceTask(card.tasks, bumped) },
    events: [
      {
        ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: SERVER, taskId, agent },
        ...{ type: 'task.bumped', from: 'running', to: 'paused', sessionId, ranMs, byCardId },
      },
    ],
  };
}

/** The user asks to continue a paused task. It waits for a slot, ahead of cards in Ready. */
export function requestResume(card: Card, ctx: EventContext): Change {
  const task = taskIn(card, 'paused', 'resume');
  if (task.resumeRequestedAt !== undefined) throw new DomainError(`Card ${card.id} is already waiting to resume`);
  return {
    card: { ...card, tasks: replaceTask(card.tasks, { ...task, resumeRequestedAt: ctx.at }) },
    events: [
      {
        ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: USER, taskId: task.id, agent: task.agent },
        ...{ type: 'task.resume_requested', from: 'paused', to: 'paused' },
      },
    ],
  };
}

/** paused → running, in the same session, once a slot is free. Returns the task to resume with the change. */
export function continuePausedTask(card: Card, ctx: EventContext): Change & { task: WorkedTask } {
  const task = taskIn(card, 'paused', 'continue');
  if (task.resumeRequestedAt === undefined) throw new DomainError(`Card ${card.id} was not asked to resume`);
  const resumed = workedTask({ ...unqueued(task), status: 'running' });
  const held = task.heldStart === undefined ? {} : { held: task.heldStart.kind };
  return {
    task: resumed,
    card: { ...card, tasks: replaceTask(card.tasks, resumed) },
    events: [
      {
        ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: SERVER, taskId: task.id, agent: task.agent },
        ...{ type: 'task.resumed', from: 'paused', to: 'running', sessionId: task.sessionId, ...held },
      },
    ],
  };
}

/**
 * running, paused or asking → failed, stopped by the user. The card goes to, or stays in, Needs review, where a
 * rejection restarts the task. A task held for a slot before its first session is marked as never started, so the
 * rejection starts it fresh instead of resuming a session that does not exist.
 */
export function killTask(card: Card, ctx: EventContext): Change {
  const asking = askingTask(card);
  if (asking) return killAskingTask(card, asking, ctx);
  requireColumn(card, 'running', 'kill');
  const task = activeTask(card);
  if (!task) throw new DomainError(`Cannot kill card ${card.id}: no task is running or paused`);
  const beforeStart = task.heldStart?.kind === 'launch' ? { beforeStart: true as const } : {};
  const killed: Task = { ...unqueued(task), status: 'failed', failure: { kind: 'stopped_by_user', ...beforeStart } };
  const from = task.status as 'running' | 'paused';
  return {
    card: { ...card, column: 'needs_review', tasks: replaceTask(card.tasks, killed) },
    events: [
      {
        ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: USER, taskId: task.id, agent: task.agent },
        ...{ type: 'task.killed', from, to: 'failed' },
      },
      reviewRequested(card.id, { kind: 'task_failed', taskId: task.id }, ctx),
    ],
  };
}

/** Whether the task was stopped while held for a slot, before its first session started. */
export function neverStarted(task: Task): boolean {
  return task.failure?.kind === 'stopped_by_user' && task.failure.beforeStart === true;
}

/** Where a waiting task stands in the resume queue: conflict tasks first, then bumped tasks, then the rest. */
function resumeRank(task: Task): number {
  if (task.updatesFrom !== undefined) return 0;
  return task.bumped === true ? 1 : 2;
}

/**
 * Paused tasks waiting to resume, in the order they go on: a held conflict task from To merge first, then tasks bumped
 * to make room for one, then the rest; each group oldest request first.
 */
export function resumeQueue(cards: readonly Card[]): Card[] {
  return cards
    .flatMap((card) => {
      const task = card.column === 'running' ? activeTask(card) : undefined;
      const at = task?.resumeRequestedAt;
      return task === undefined || at === undefined ? [] : [{ card, at, rank: resumeRank(task) }];
    })
    .sort((a, b) => a.rank - b.rank || a.at.localeCompare(b.at))
    .map(({ card }) => card);
}
