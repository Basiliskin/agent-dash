/**
 * Ticket cards: a chain's last task proposes cards, such as the tickets of a spec, and approving its card makes them.
 * A ticket card blocked by others waits in Backlog until they are cleared. Types only.
 */
import type { CardColumn, CardId, TaskId } from './base.js';

/** One card a task proposes, as the user reviews it. `blockedBy` names earlier cards of the same list, from 1. */
export interface ProposedCard {
  title: string;
  goal: string;
  template: string;
  blockedBy: number[];
}

/** The card and task a ticket card was made from, and its number in that task's list. */
export interface TicketLink {
  cardId: CardId;
  taskId: TaskId;
  number: number;
}

/** A ticket card as another card lists it. */
export interface TicketCardView {
  cardId: CardId;
  title: string;
  column: CardColumn;
  /** Done, and merged from the Board if it opened a pull request: it no longer blocks anything. */
  cleared: boolean;
}
