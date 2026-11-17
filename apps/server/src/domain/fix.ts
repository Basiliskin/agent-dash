import type { BoardEvent, TaskFailureReason } from '@agent-board/events';
import { DomainError, SERVER, requireColumn, type Card, type Change, type EventContext, type Task } from './card.js';
import { rejectCard, waitsOnAnswers } from './review.js';

/**
 * Failures an agent can fix by itself in the same session: its final message could not be read, or it left out
 * what the board needs. The board asks it once a run on its own, and the user can ask again.
 */
export type FixableFailure = Extract<
  TaskFailureReason,
  {
    kind:
      | 'plan_edit_invalid'
      | 'questions_invalid'
      | 'cards_invalid'
      | 'handoff_note_incomplete'
      | 'no_report'
      | 'merge_unfinished';
  }
>;

const FIXABLE: ReadonlySet<TaskFailureReason['kind']> = new Set([
  'plan_edit_invalid',
  'questions_invalid',
  'cards_invalid',
  'handoff_note_incomplete',
  'no_report',
  'merge_unfinished',
]);

export function agentCanFix(reason: TaskFailureReason | undefined): reason is FixableFailure {
  return reason !== undefined && FIXABLE.has(reason.kind);
}

/** What the agent has to fix, in one sentence for it and for the card's history. */
export function whatToFix(reason: FixableFailure): string {
  switch (reason.kind) {
    case 'plan_edit_invalid':
      return `The board could not read your plan edits: ${reason.message}.`;
    case 'questions_invalid':
      return `The board could not read your questions: ${reason.message}.`;
    case 'cards_invalid':
      return `The board could not take your cards: ${reason.message}.`;
    case 'handoff_note_incomplete':
      return `Your handoff note lacks ${reason.missing.join(', ')}.`;
    case 'no_report':
      return 'REPORT.md is missing or empty in the card’s folder.';
    case 'merge_unfinished':
      return `origin/${reason.base} is not merged and committed on your branch yet.`;
  }
}

/**
 * Instead of failing the task, keeps it running and asks its agent to fix its final message, when the failure is
 * one it can fix and the board has not asked yet in this run. Nothing when the task should fail.
 */
export function requestFix(
  card: Card,
  task: Task,
  reason: TaskFailureReason,
  ctx: EventContext,
): { task: Task; event: BoardEvent } | undefined {
  if (!agentCanFix(reason) || task.fixAsked === true || task.sessionId === undefined) return undefined;
  return {
    task: { ...task, fixAsked: true },
    event: {
      id: ctx.nextId(),
      type: 'task.fix_requested',
      at: ctx.at,
      cardId: card.id,
      actor: SERVER,
      taskId: task.id,
      agent: task.agent,
      from: 'running',
      to: 'running',
      sessionId: task.sessionId,
      reason,
    },
  };
}

/** The failed task whose agent the user may ask to fix it, when the card stopped for one. */
export function fixableTask(card: Card): (Task & { failure: FixableFailure }) | undefined {
  if (card.column !== 'needs_review' || waitsOnAnswers(card)) return undefined;
  const task = [...card.tasks].reverse().find((t) => t.status === 'failed');
  return task && agentCanFix(task.failure) ? { ...task, failure: task.failure } : undefined;
}

/**
 * The user asks the failed task's agent to fix what it left out. It is a send-back whose comment the board writes,
 * so the task continues in its own session. A failed task is the last that ran, so the send-back goes to it. Also
 * returns the failure, which the session's next input explains.
 */
export function askAgentToFix(
  card: Card,
  ctx: EventContext,
  canChangeFiles: (agent: string) => boolean,
): { change: Change; failure: FixableFailure } {
  requireColumn(card, 'needs_review', 'ask a fix for');
  const task = fixableTask(card);
  if (!task) {
    throw new DomainError(`Card ${card.id} has no failed task its agent can fix`);
  }
  return { change: rejectCard(card, whatToFix(task.failure), ctx, canChangeFiles), failure: task.failure };
}
