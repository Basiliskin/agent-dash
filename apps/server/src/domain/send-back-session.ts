import type { BoardEvent, FreshSessionReason, HandoffNote, TaskReopened } from '@agent-board/events';
import type { Card, Task } from './card.js';

/** A session already sent back this many times starts fresh on its next send-back. */
export const SEND_BACKS_BEFORE_FRESH = 2;

/** A session whose last run cost this much or more, in US dollars, starts fresh on its next send-back. */
export const COSTLY_RUN_USD = 3;

/**
 * What the choice reads beside the card: its history, what the task's last run cost, if it reported it, and the
 * fresh send-back whose session never ran, if the task's current session is one (see `unstartedFresh`).
 */
export interface SessionFacts {
  readonly history: readonly BoardEvent[];
  readonly lastRunCostUsd?: number;
  readonly unstarted?: TaskReopened;
}

/**
 * Whether a send-back to `task` starts it in a fresh session, and why; nothing when it resumes its own. Each resume
 * re-reads the whole session so far, so a long one costs more on every send-back. A task that finished starts fresh
 * when other tasks ran after it (findings from a checker or reviewer, which its session never saw), when its session
 * was sent back often already, or when its last run cost a lot. A task that failed resumes, since where it stopped
 * is in its session and not in a handoff note; so does an agent asked to fix its final message, which never comes here.
 * A fresh session that never ran is never resumed.
 */
export function freshSessionReason(card: Card, task: Task, facts: SessionFacts): FreshSessionReason | undefined {
  // Its fresh session never ran (stopped while it waited for a slot, or it could not start): there is nothing to
  // resume, so it starts fresh again, whatever state the task is in now.
  if (facts.unstarted?.fresh !== undefined) return facts.unstarted.fresh;
  if (task.status !== 'done') return undefined;
  const later = card.tasks.slice(card.tasks.findIndex((t) => t.id === task.id) + 1);
  if (later.some((t) => t.status === 'done' || t.status === 'failed')) return 'later_work';
  if (sendBacksInto(facts.history, task) >= SEND_BACKS_BEFORE_FRESH) return 'sent_back_often';
  if ((facts.lastRunCostUsd ?? 0) >= COSTLY_RUN_USD) return 'costly_run';
  return undefined;
}

/** How many send-backs resumed the task's current session. A fresh session's own start does not count. */
function sendBacksInto(history: readonly BoardEvent[], task: Task): number {
  return history.filter(
    (e) =>
      e.type === 'task.reopened' && e.taskId === task.id && e.sessionId === task.sessionId && e.fresh === undefined,
  ).length;
}

/**
 * The fresh send-back that gave the task its current session, when `claude` never started that session: it was
 * stopped while it waited for a slot, its brief could not be made, or `claude` could not be spawned. Only `claude`'s
 * own `init` line proves the session exists; the runner's own lines, such as a spawn error, do not. `lines` are the
 * card's session lines.
 */
export function unstartedFresh(
  history: readonly BoardEvent[],
  lines: readonly { readonly taskId: string; readonly at: string; readonly kind: string }[],
  task: Task,
): TaskReopened | undefined {
  const fresh = [...history]
    .reverse()
    .find(
      (e): e is TaskReopened =>
        e.type === 'task.reopened' && e.taskId === task.id && e.sessionId === task.sessionId && e.fresh !== undefined,
    );
  if (fresh === undefined) return undefined;
  return lines.some((l) => l.kind === 'init' && l.taskId === task.id && l.at >= fresh.at) ? undefined : fresh;
}

/** The handoff note the task last finished with, which a send-back clears from the task; none if it never finished. */
export function lastHandoffNote(history: readonly BoardEvent[], taskId: string): HandoffNote | undefined {
  const finished = [...history].reverse().find((e) => e.type === 'task.finished' && e.taskId === taskId);
  return finished?.type === 'task.finished' ? finished.handoffNote : undefined;
}
