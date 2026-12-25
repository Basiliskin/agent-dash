import type { Card } from './card.js';
import { atCheckpoint } from './checkpoint.js';
import { settingsToApply } from './project-setup.js';
import { reviewedTask, taskToContinueWith, waitsOnAnswers, type WorkedTask } from './review.js';

/**
 * The task whose branch approving the card would publish as its whole result: if that branch has no commits, the card
 * made no changes. None when approving does something else: the chain goes on, the last task failed, general work, a
 * card that proposed cards or project settings, or one that already opened its pull request.
 */
export function taskThatMustChange(card: Card): WorkedTask | undefined {
  if (card.column !== 'needs_review' || card.work.kind !== 'repo') return undefined;
  if (waitsOnAnswers(card) || atCheckpoint(card) || taskToContinueWith(card)) return undefined;
  if (card.pullRequestUrl !== undefined || card.cardsProposal || settingsToApply(card)) return undefined;
  const task = reviewedTask(card);
  return task.status === 'done' ? task : undefined;
}
