import type { BoardEvent, CardTileView } from '@agent-board/events';

/** Who moved the card to Ready: the user, its project's Backlog setting, or the blocker that cleared last. */
export function movedToReady(event: Extract<BoardEvent, { type: 'card.moved_to_ready' }>): string {
  if (event.byProject === true) return 'Moved to Ready by its project’s Backlog setting';
  if (event.unblockedBy !== undefined) return `Moved to Ready: card ${event.unblockedBy} cleared the way`;
  return 'Moved to Ready';
}

/** Why a new card waits in Backlog though its project's Backlog setting starts its kind, for its "Created" line. */
export function waitsLine(event: Extract<BoardEvent, { type: 'card.created' }>): string {
  return event.waitsInBacklog === undefined ? '' : `. Waits in Backlog: ${event.waitsInBacklog}`;
}

/** For a card's tile: whether its project's Backlog setting moved it to Ready, which the tile marks "Started by project". */
export function startedByProject(history: readonly BoardEvent[]): Pick<CardTileView, 'startedByProject'> {
  return history.some((e) => e.type === 'card.moved_to_ready' && e.byProject === true)
    ? { startedByProject: true }
    : {};
}
