import type { BoardEvent, TaskId } from '@agent-board/events';
import type { Card, Task } from './card.js';
import { atCheckpoint } from './checkpoint.js';
import { taskBeforeFinder } from './review.js';

/** How many times Auto sends one failed task back, or the work back for one task's findings, before it stops. */
export const AUTO_SEND_BACKS = 2;

/** Auto's answer to a task's blocking findings: why it leaves them to the user, or the send-back it sends. */
export type FindingsAnswer = { readonly hold: string } | { readonly comment: string; readonly words: string };

/**
 * Blocking findings go back as a send-back, with the findings as the comment, a few times at most for the same task:
 * the work goes to the agent that made it, and the task that found them checks again after it.
 */
export function answerFindings(
  card: Card,
  taskId: TaskId,
  history: readonly BoardEvent[],
  overCostLimit: boolean,
): FindingsAnswer {
  const task = card.tasks.find((t) => t.id === taskId);
  const findings = task?.handoffNote?.blocking;
  if (task === undefined || findings === undefined) return { hold: 'The blocking findings are gone' };
  const sent = findingsSentBack(history, task);
  const fixable = checkFailed(history, task) || taskBeforeFinder(card) !== undefined;
  const why = findingsLeftToUser(card, { agent: task.agent, fixable }, sent, overCostLimit);
  if (why !== undefined) return { hold: why };
  const words = `Send the work back for ${task.agent}’s blocking findings (${String(sent + 1)} of ${String(AUTO_SEND_BACKS)})`;
  return { comment: findingsComment(task.agent, findings), words };
}

/**
 * Whether the task's own work failed the project's check, the last time it ran: the task that committed that work
 * fixes it, even when nothing ran before it.
 */
function checkFailed(history: readonly BoardEvent[], task: Task): boolean {
  const ran = history.filter((event) => event.type === 'task.check_ran' && event.taskId === task.id).at(-1);
  return ran?.type === 'task.check_ran' && !ran.passed;
}

/**
 * Why Auto leaves blocking findings to the user: a checkpoint, no task to fix them (nothing ran before their finder
 * and they are not its own failed check), the cost limit, or sent back enough already.
 */
function findingsLeftToUser(
  card: Card,
  finder: { agent: string; fixable: boolean },
  sent: number,
  over: boolean,
): string | undefined {
  const { agent } = finder;
  if (atCheckpoint(card)) return 'Checkpoints stop for you, even with Auto on';
  if (!finder.fixable) return `Nothing ran before the ${agent} to fix its findings: they are about the card’s goal`;
  if (over) return 'Over its cost limit, so the server refuses a send-back';
  if (sent < AUTO_SEND_BACKS) return undefined;
  return `Auto sent the work back for ${agent}’s blocking findings ${String(sent)} times already`;
}

/** The send-back comment for a task's blocking findings, numbered as the agent wrote them. */
export function findingsComment(agent: string, findings: readonly string[]): string {
  const list = findings.map((finding, i) => `${String(i + 1)}. ${finding}`);
  return [`The ${agent} found problems that must be fixed before review:`, '', ...list].join('\n');
}

/** How many times Auto sent the work back for this task's blocking findings: rejections answering its stops. */
function findingsSentBack(history: readonly BoardEvent[], task: Task): number {
  let stopOnTask = false;
  let sent = 0;
  for (const event of history) {
    if (event.type === 'card.review_requested') {
      stopOnTask = event.reason.kind === 'blocking_findings' && event.reason.taskId === task.id;
    } else if (event.type === 'card.rejected' && event.auto === true && stopOnTask) {
      sent += 1;
    }
  }
  return sent;
}
