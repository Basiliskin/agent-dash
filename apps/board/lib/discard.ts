import type { CardSummaryView, CardTileView } from '@agent-board/events';
import { columnLabel } from './board-columns';

/** A card waiting in Needs review on a failed task can be discarded: nothing more runs, and it moves to Done. */
export function canDiscard(card: Pick<CardTileView, 'column' | 'review'>): boolean {
  const reason = card.review?.reason;
  return card.column === 'needs_review' && (reason === 'task_failed' || reason === 'resume_failed');
}

/** What the confirm before discarding says: what stops, what is kept, and where the card goes. */
export function discardQuestion(card: Pick<CardSummaryView, 'title' | 'work'>): string {
  const kept = card.work === 'general' ? 'Its folder and history are kept' : 'Its branches and history are kept';
  return (
    `Discard “${card.title}”? No agent runs on it again and nothing is pushed. ` +
    `${kept}, and it moves to Done, where you can archive or delete it.`
  );
}

/**
 * A Done card the user discarded: the last task that ran failed. An approved card's last task, or a stopped
 * checkpoint's, is always done.
 */
export function wasDiscarded(card: Pick<CardSummaryView, 'column' | 'chain'>): boolean {
  if (card.column !== 'done') return false;
  const last = card.chain.findLast((step) => step.status === 'done' || step.status === 'failed');
  return last?.status === 'failed';
}

/** The card's column as its chip shows it: Done says whether the card was discarded. */
export function columnText(card: Pick<CardSummaryView, 'column' | 'chain'>): string {
  return wasDiscarded(card) ? 'Done · discarded' : columnLabel(card.column);
}
