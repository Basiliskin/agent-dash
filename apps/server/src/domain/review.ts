import type { TaskStatus } from '@agent-board/events';
import {
  DomainError,
  USER,
  replaceTask,
  requireColumn,
  type Card,
  type Change,
  type EventContext,
  type Task,
} from './card.js';

/** A task that ran, with the workspace it ran in. */
export type WorkedTask = Task & { readonly sessionId: string; readonly worktreePath: string; readonly branch: string };

/** The task the user is reviewing: the last one that ran. */
export function reviewedTask(card: Card): WorkedTask {
  const task = [...card.tasks].reverse().find((t) => t.status === 'done' || t.status === 'failed');
  if (!task) throw new DomainError(`Card ${card.id} has no finished task to review`);
  return workedTask(task);
}

/** The task with its workspace, which every task has from the moment it starts. */
export function workedTask(task: Task): WorkedTask {
  if (!task.sessionId || !task.worktreePath || !task.branch) {
    throw new DomainError(`Task ${task.id} has no workspace`);
  }
  return { ...task, sessionId: task.sessionId, worktreePath: task.worktreePath, branch: task.branch };
}

/** The task whose branch approval publishes. Only finished work can be approved; failed work is rejected. */
export function taskToApprove(card: Card): WorkedTask {
  requireColumn(card, 'needs_review', 'approve');
  const task = reviewedTask(card);
  if (task.status !== 'done') throw new DomainError(`Cannot approve card ${card.id}: its last task failed`);
  return task;
}

/** Needs review → Done. `pullRequestUrl` is the draft pull request the server opened, if any. */
export function approveCard(card: Card, published: { pullRequestUrl?: string }, ctx: EventContext): Change {
  taskToApprove(card);
  const url = published.pullRequestUrl === undefined ? {} : { pullRequestUrl: published.pullRequestUrl };
  return {
    card: { ...card, column: 'done', ...url },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.approved',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        from: 'needs_review',
        to: 'done',
        ...url,
      },
    ],
  };
}

/** Needs review → Running. The reviewed task runs again in its own session, with the comment as input. */
export function rejectCard(card: Card, comment: string, ctx: EventContext): Change {
  requireColumn(card, 'needs_review', 'reject');
  if (comment.trim() === '') throw new DomainError('A rejection needs a comment for the agent');
  const task = reviewedTask(card);
  const from = task.status as Extract<TaskStatus, 'done' | 'failed'>;
  const reopened: Task = {
    id: task.id,
    agent: task.agent,
    title: task.title,
    status: 'running',
    sessionId: task.sessionId,
    worktreePath: task.worktreePath,
    branch: task.branch,
  };
  const base = { at: ctx.at, cardId: card.id, actor: USER, comment } as const;
  return {
    card: { ...card, column: 'running', tasks: replaceTask(card.tasks, reopened) },
    events: [
      {
        ...base,
        id: ctx.nextId(),
        type: 'card.rejected',
        from: 'needs_review',
        to: 'running',
        returnedToTaskId: task.id,
      },
      {
        ...base,
        id: ctx.nextId(),
        type: 'task.reopened',
        taskId: task.id,
        agent: task.agent,
        from,
        to: 'running',
        sessionId: task.sessionId,
      },
    ],
  };
}

/** The draft pull request's title and description: the card's goal and the task's handoff note. */
export function pullRequestText(card: Card): { title: string; body: string } {
  const note = taskToApprove(card).handoffNote;
  const sections = note
    ? ['## Done', note.done, '## Found', note.found, '## Left', note.left, '## Risks', note.risks]
    : [];
  return { title: card.title, body: ['## Goal', card.goal.trim(), ...sections].join('\n\n') };
}
