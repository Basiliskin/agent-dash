import type { BoardEvent } from '@agent-board/events';
import {
  DomainError,
  USER,
  replaceTask,
  requireColumn,
  withoutProposal,
  type Card,
  type Change,
  type EventContext,
  type Task,
} from './card.js';

/**
 * The failed task a card in Needs review waits on: the last task that ran, when it failed. Nothing while a task waits
 * on answers, or when the last task that ran is done.
 */
export function failedTaskWaitedOn(card: Card): Task | undefined {
  if (card.column !== 'needs_review' || card.tasks.some((t) => t.status === 'asking')) return undefined;
  const last = [...card.tasks].reverse().find((t) => t.status === 'done' || t.status === 'failed');
  return last?.status === 'failed' ? last : undefined;
}

/**
 * Needs review → Done: the user gives up on a card whose task failed. The failed task stays failed, every task not
 * started is cancelled, and any proposal is dropped. Nothing is published; the card's branches are kept.
 */
export function discardCard(card: Card, ctx: EventContext): Change {
  requireColumn(card, 'needs_review', 'discard');
  const failed = failedTaskWaitedOn(card);
  if (!failed) throw new DomainError(`Cannot discard card ${card.id}: it does not wait on a failed task`);
  const discardEventId = ctx.nextId();
  const discard: BoardEvent = {
    id: discardEventId,
    type: 'card.discarded',
    at: ctx.at,
    cardId: card.id,
    actor: USER,
    from: 'needs_review',
    to: 'done',
    taskId: failed.id,
  };
  const cancelled = cancelPending(card, { discardEventId }, ctx);
  return {
    card: { ...withoutProposal(card), column: 'done', tasks: cancelled.tasks },
    events: [discard, ...cancelled.events],
  };
}

/**
 * Every `pending` task of the card cancelled by the user, with its `task.cancelled` event linked to the decision that
 * cancelled it: Stop here at a checkpoint, or Discard.
 */
export function cancelPending(
  card: Card,
  cause: { readonly stopEventId: string } | { readonly discardEventId: string },
  ctx: EventContext,
): { tasks: readonly Task[]; events: BoardEvent[] } {
  const pending = card.tasks.filter((t) => t.status === 'pending');
  const cancelled = pending.map((t): Task => ({ ...t, status: 'cancelled' }));
  const events = pending.map((t): BoardEvent => ({
    ...{ id: ctx.nextId(), type: 'task.cancelled', at: ctx.at, cardId: card.id, actor: USER },
    ...{ taskId: t.id, agent: t.agent, from: 'pending', to: 'cancelled', ...cause },
  }));
  return { tasks: cancelled.reduce(replaceTask, card.tasks), events };
}
