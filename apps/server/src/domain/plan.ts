import type { BoardEvent, ChainStep, CheckpointThen, EventId, NewTask, PlanEdit, TaskId } from '@agent-board/events';
import { DomainError, USER, type Card, type EventContext, type Proposal, type Task } from './card.js';
import type { WrittenEdit } from './plan-edits.js';
import { reviewMarks } from './review-steps.js';

/** Turns written edits into plan edits on the card's tasks, or says why one cannot apply. */
export function resolvePlanEdits(
  card: Card,
  edits: readonly WrittenEdit[],
  rules: ResolveRules,
): { ok: true; edits: PlanEdit[] } | { ok: false; message: string } {
  try {
    return { ok: true, edits: edits.map((edit) => resolve(card, edit, rules)) };
  } catch (error) {
    if (error instanceof DomainError) return { ok: false, message: error.message };
    throw error;
  }
}

interface ResolveRules {
  proposer: TaskId;
  isAgent: (name: string) => boolean;
  /** The checkpoint a new task for the agent gets: set for an agent the card stops after by default. */
  checkpointOf?: ((agent: string) => CheckpointThen | undefined) | undefined;
  nextId: () => string;
}

function resolve(card: Card, edit: WrittenEdit, rules: ResolveRules): PlanEdit {
  const pending = (position: number): TaskId => {
    const task = taskAt(card, position);
    if (task.status !== 'pending') throw new DomainError(`Task ${String(position)} has already started`);
    return task.id;
  };
  const removable = (position: number): TaskId => {
    if (taskAt(card, position).projectStep) {
      throw new DomainError(
        `Task ${String(position)} is one of the project's review steps: it cannot be cancelled or split`,
      );
    }
    return pending(position);
  };
  switch (edit.kind) {
    case 'add':
      return resolveAdd(card, edit, rules);
    case 'split':
      edit.into.forEach((t) => {
        requireAgent(t.agent, rules);
      });
      return {
        kind: 'split_task',
        taskId: removable(edit.position),
        into: edit.into.map((task) => ({ task: withDefaultStop(task, rules), newTaskId: rules.nextId() })),
      };
    case 'reorder':
      if (new Set(edit.order).size !== edit.order.length) throw new DomainError('A reorder names a task twice');
      return { kind: 'reorder', order: edit.order.map(pending) };
    case 'cancel':
      return { kind: 'cancel_task', taskId: removable(edit.position) };
  }
}

function resolveAdd(card: Card, edit: Extract<WrittenEdit, { kind: 'add' }>, rules: ResolveRules): PlanEdit {
  requireAgent(edit.task.agent, rules);
  const after = edit.after === undefined ? undefined : taskAt(card, edit.after);
  if (after && after.id !== rules.proposer && after.status !== 'pending') {
    throw new DomainError('A task can only be added after this task or one that has not started');
  }
  return {
    kind: 'add_task',
    task: withDefaultStop(edit.task, rules),
    newTaskId: rules.nextId(),
    ...(after ? { after: after.id } : {}),
  };
}

/** The new task, a checkpoint when its agent stops by default. */
function withDefaultStop(task: NewTask, rules: Pick<ResolveRules, 'checkpointOf'>): ChainStep {
  const checkpoint = rules.checkpointOf?.(task.agent);
  return checkpoint === undefined ? task : { ...task, checkpoint };
}

function requireAgent(agent: string, rules: ResolveRules): void {
  if (!rules.isAgent(agent)) throw new DomainError(`There is no agent "${agent}"`);
}

function taskAt(card: Card, position: number): Task {
  const task = card.tasks[position - 1];
  if (!task)
    throw new DomainError(`The chain has no task ${String(position)}: number tasks as the chain was before your edits`);
  return task;
}

/** What the board needs to put the chain's checks back after new work. */
export interface CheckRules {
  /** Whether the agent can change files: its tasks are work; the others are checks. */
  readonly changesFiles: (agent: string) => boolean;
  readonly checkpointOf?: ((agent: string) => CheckpointThen | undefined) | undefined;
  readonly nextId: () => string;
}

/**
 * The checks to run again when plan edits add work behind them: the tasks after the chain's last work that change no
 * files, such as a reviewer and a checker, in their order, added at the end of the chain. None when the edits add no
 * work, when the checks still follow the new work, in general work (every task there may write), or when the chain
 * has no checks after its work.
 */
export function checksAgain(card: Card, edits: readonly PlanEdit[], rules: CheckRules): PlanEdit[] {
  if (card.work.kind === 'general' || edits.length === 0) return [];
  const live = (tasks: readonly Task[]): Task[] => tasks.filter((t) => t.status !== 'cancelled');
  const before = live(card.tasks);
  const checks = before.slice(lastWork(before, rules) + 1);
  const after = live(proposedChain({ ...card, proposal: { taskId: '', agent: '', edits: asProposed(edits) } }));
  const work = lastWork(after, rules);
  const known = new Set(card.tasks.map((t) => t.id));
  const lastIsNew = work !== -1 && !known.has(String(after[work]?.id));
  const behind = new Set(after.slice(work + 1).map((t) => t.agent));
  if (checks.length === before.length || !lastIsNew || checks.every((c) => behind.has(c.agent))) return [];
  return checks.map((check) => ({
    kind: 'add_task',
    task: { ...withDefaultStop({ agent: check.agent, title: check.title }, rules), ...reviewMarks(check) },
    newTaskId: rules.nextId(),
  }));
}

/** The reason recorded with a check the board adds back. */
export const CHECK_AGAIN_REASON = 'Added by the board: new work runs the chain’s checks again';

/** Where the last task that changes files is in `tasks`, or -1 when none does. */
function lastWork(tasks: readonly Task[], rules: CheckRules): number {
  return tasks.map((t) => rules.changesFiles(t.agent)).lastIndexOf(true);
}

function asProposed(edits: readonly PlanEdit[]): Proposal['edits'] {
  return edits.map((edit) => ({ eventId: '', edit, reason: '' }));
}

/**
 * The card's tasks as they will be once the proposal's edits apply. Edits name tasks as the chain was before any of
 * them, so several tasks added after the same one keep the order they were written in.
 */
export function proposedChain(card: Card): readonly Task[] {
  const lastAdded = new Map<TaskId, TaskId>();
  return requireProposal(card).edits.reduce((tasks, { edit }) => {
    if (edit.kind !== 'add_task' || edit.after === undefined) return applyEdit(tasks, edit);
    const after = lastAdded.get(edit.after) ?? edit.after;
    lastAdded.set(edit.after, edit.newTaskId);
    return applyEdit(tasks, { ...edit, after });
  }, card.tasks);
}

/** The card's tasks with the proposal's edits applied, and the events for tasks the edits cancelled. */
export function applyProposal(card: Card, ctx: EventContext): { tasks: readonly Task[]; events: BoardEvent[] } {
  const events = requireProposal(card).edits.flatMap(({ edit, eventId }) =>
    cancelledBy(edit).map((id) => taskCancelled(card, id, eventId, ctx)),
  );
  return { tasks: proposedChain(card), events };
}

export function requireProposal(card: Card): Proposal {
  if (!card.proposal) throw new DomainError(`Card ${card.id} has no plan edits to approve`);
  return card.proposal;
}

function applyEdit(tasks: readonly Task[], edit: PlanEdit): readonly Task[] {
  switch (edit.kind) {
    case 'add_task': {
      const added: Task = { id: edit.newTaskId, ...edit.task, status: 'pending' };
      return insertAfter(tasks, edit.after, [added]);
    }
    case 'split_task': {
      const parts = edit.into.map(({ task, newTaskId }): Task => ({ id: newTaskId, ...task, status: 'pending' }));
      return insertAfter(cancel(tasks, edit.taskId), edit.taskId, parts);
    }
    case 'reorder':
      return reorder(tasks, edit.order);
    case 'cancel_task':
      return cancel(tasks, edit.taskId);
  }
}

function insertAfter(tasks: readonly Task[], after: TaskId | undefined, added: readonly Task[]): readonly Task[] {
  const index = after === undefined ? -1 : tasks.findIndex((t) => t.id === after);
  if (index === -1) return [...tasks, ...added];
  return [...tasks.slice(0, index + 1), ...added, ...tasks.slice(index + 1)];
}

function cancel(tasks: readonly Task[], id: TaskId): readonly Task[] {
  return tasks.map((t) => (t.id === id ? { ...t, status: 'cancelled' } : t));
}

/** The named tasks take each other's places, in the given order; every other task stays where it is. */
function reorder(tasks: readonly Task[], order: readonly TaskId[]): readonly Task[] {
  const listed = order.flatMap((id) => tasks.filter((t) => t.id === id));
  const slots = tasks.flatMap((t, i) => (order.includes(t.id) ? [i] : []));
  return tasks.map((t, i) => listed[slots.indexOf(i)] ?? t);
}

function cancelledBy(edit: PlanEdit): TaskId[] {
  if (edit.kind === 'cancel_task' || edit.kind === 'split_task') return [edit.taskId];
  return [];
}

function taskCancelled(card: Card, taskId: TaskId, planEditEventId: EventId, ctx: EventContext): BoardEvent {
  const task = card.tasks.find((t) => t.id === taskId);
  return {
    id: ctx.nextId(),
    type: 'task.cancelled',
    at: ctx.at,
    cardId: card.id,
    actor: USER,
    taskId,
    agent: task?.agent ?? '',
    from: 'pending',
    to: 'cancelled',
    planEditEventId,
  };
}

/** Describes a plan edit in words, naming tasks by their number in the chain as it stands. */
export function describePlanEdit(card: Card, edit: PlanEdit): string {
  const name = (id: TaskId): string => {
    const index = card.tasks.findIndex((t) => t.id === id);
    const task = card.tasks[index];
    return task ? `task ${String(index + 1)} (${task.agent}: ${task.title})` : 'a task';
  };
  switch (edit.kind) {
    case 'add_task':
      return `Add ${edit.task.agent}: ${edit.task.title}, ${edit.after ? `after ${name(edit.after)}` : 'at the end'}`;
    case 'split_task':
      return `Split ${name(edit.taskId)} into ${edit.into.map((p) => `${p.task.agent}: ${p.task.title}`).join('; ')}`;
    case 'reorder':
      return `Run ${edit.order.map(name).join(', then ')}`;
    case 'cancel_task':
      return `Cancel ${name(edit.taskId)}`;
  }
}
