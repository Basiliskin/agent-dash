import type { CardColumn, CardSummaryView, ChainStepView, TaskStatus } from '@agent-board/events';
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

/** Only a Backlog card can be moved to Ready by the user. General work waits until it can run (milestone 8, step 2). */
export function canMoveToReady(card: CardSummaryView): boolean {
  return card.column === 'backlog' && card.work === 'repo';
}

/** A mark on the tile for general work, which has no repo. */
export function workMark(card: CardSummaryView): string | undefined {
  return card.work === 'general' ? 'No repo' : undefined;
}

/** Cards in Ready wait there until the server has a free slot for them. */
export function waitingNote(card: CardSummaryView): string | undefined {
  return card.column === 'ready' ? 'Waiting for a free slot' : undefined;
}

const MARKS: Record<TaskStatus, string> = {
  pending: '',
  running: ' ▶',
  done: ' ✓',
  interrupted: ' ⏸',
  paused: ' ‖',
  failed: ' ✗',
  cancelled: ' –',
};

/** The card's chain on its tile, each agent with a mark for how its task stands: "builder ✓ → reviewer ▶". */
export function chainLine(chain: readonly ChainStepView[]): string {
  return chain.map((step) => `${step.agent}${MARKS[step.status]}`).join(' → ');
}
