import type { BoardEvent, CardId, MadeCardView } from '@agent-board/events';
import type { Card } from '../domain/card.js';

/** How many cards a schedule, webhook or the issue sync lists: enough for a few weeks of a daily schedule. */
const SHOWN = 30;

/**
 * The cards a schedule, webhook or the issue sync made, newest first: when each was made (its first event), where
 * it is now, and whether a failed task holds it.
 */
export function madeCards(cards: readonly Card[], history: (id: CardId) => readonly BoardEvent[]): MadeCardView[] {
  return cards
    .map((card) => ({
      cardId: card.id,
      title: card.title,
      at: history(card.id)[0]?.at ?? '',
      column: card.column,
      failed: card.column === 'needs_review' && card.tasks.some((t) => t.status === 'failed'),
    }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, SHOWN);
}
