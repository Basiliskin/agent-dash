import type { CardColumn, CardSummaryView } from '@agent-board/events';
import { BOARD_COLUMNS } from './board-columns';

/** The cards in each column, in the order the server listed them. Every column is present, even when empty. */
export function groupCardsByColumn(cards: readonly CardSummaryView[]): Record<CardColumn, CardSummaryView[]> {
  const groups = Object.fromEntries(BOARD_COLUMNS.map((c) => [c.id, [] as CardSummaryView[]])) as Record<
    CardColumn,
    CardSummaryView[]
  >;
  for (const card of cards) groups[card.column].push(card);
  return groups;
}

/** Only a Backlog card can be moved to Ready by the user. */
export function canMoveToReady(card: CardSummaryView): boolean {
  return card.column === 'backlog';
}

/** Cards in Ready wait there until the server has a free slot for them. */
export function waitingNote(card: CardSummaryView): string | undefined {
  return card.column === 'ready' ? 'Waiting for a free slot' : undefined;
}
