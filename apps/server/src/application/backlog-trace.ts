import type { BoardEvent } from '@agent-board/events';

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
