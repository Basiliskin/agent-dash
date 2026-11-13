import {
  DomainError,
  SERVER,
  failed,
  replaceTask,
  reviewRequested,
  runningTask,
  type Card,
  type Change,
  type EventContext,
} from './card.js';
import type { WorkedTask } from './review.js';

/**
 * After a server restart, a task still marked running has lost its session.
 * The first time, it becomes interrupted (and is then resumed). A task that was already
 * resumed once fails instead, and the card goes to Needs review.
 */
export function interruptTask(card: Card, ctx: EventContext): Change {
  const task = runningTask(card);
  const sessionId = task.sessionId ?? '';
  if (task.resumed === true) {
    const settled = failed(task, { kind: 'resume_failed', message: 'Interrupted again after its one resume' });
    return {
      card: { ...card, column: 'needs_review', tasks: replaceTask(card.tasks, settled.task) },
      events: [settled.event(card.id, ctx), reviewRequested(card.id, { kind: 'resume_failed', taskId: task.id }, ctx)],
    };
  }
  return {
    card: { ...card, tasks: replaceTask(card.tasks, { ...task, status: 'interrupted' }) },
    events: [
      {
        id: ctx.nextId(),
        type: 'task.interrupted',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        taskId: task.id,
        agent: task.agent,
        from: 'running',
        to: 'interrupted',
        sessionId,
      },
    ],
  };
}

/** interrupted → running, in the same session. Returns the task to resume with the change. */
export function resumeTask(card: Card, ctx: EventContext): Change & { task: WorkedTask } {
  const task = card.tasks.find((t) => t.status === 'interrupted');
  if (!task?.sessionId || !task.worktreePath || !task.branch) {
    throw new DomainError(`Card ${card.id} has no interrupted task to resume`);
  }
  const resumed: WorkedTask = {
    ...task,
    status: 'running',
    resumed: true,
    sessionId: task.sessionId,
    worktreePath: task.worktreePath,
    branch: task.branch,
  };
  return {
    task: resumed,
    card: { ...card, tasks: replaceTask(card.tasks, resumed) },
    events: [
      {
        id: ctx.nextId(),
        type: 'task.resumed',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        taskId: task.id,
        agent: task.agent,
        from: 'interrupted',
        to: 'running',
        sessionId: task.sessionId,
      },
    ],
  };
}
