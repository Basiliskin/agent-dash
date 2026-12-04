import type { CardDetailView, TicketCardView } from '@agent-board/events';
import { columnLabel } from './board-columns';

/** A card link as the page shows it. */
interface TicketLink {
  href: string;
  text: string;
}

/** One card a task proposed, as the card page lists it before the user approves. */
interface ProposedRow {
  number: number;
  title: string;
  /** "build · blocked by 1, 2", "build · starts at once", or for findings "build · waits in Backlog". */
  facts: string;
  goal: string;
}

/** One ticket card another card lists, with where it is now. */
export interface TicketRow {
  link: TicketLink;
  state: string;
}

/** What the card page shows of ticket cards, for the parts the card has. */
export interface TicketSection {
  proposed: ProposedRow[];
  /** For a ticket card: the card it was made from. */
  source?: TicketLink;
  blockers: TicketRow[];
  made: TicketRow[];
}

const cardHref = (cardId: string) => `/cards/${cardId}`;

function row(card: TicketCardView): TicketRow {
  return {
    link: { href: cardHref(card.cardId), text: card.title },
    state: card.cleared ? 'cleared' : columnLabel(card.column),
  };
}

/** The card's ticket parts; nothing when it has none. */
export function ticketSection(
  card: Pick<CardDetailView, 'proposedCards' | 'proposedCardsWait' | 'ticket' | 'blockedBy' | 'madeCards'>,
): TicketSection | undefined {
  const start = (blockedBy: readonly number[]): string => {
    if (blockedBy.length > 0) return `blocked by ${blockedBy.join(', ')}`;
    return card.proposedCardsWait ? 'waits in Backlog' : 'starts at once';
  };
  const proposed = (card.proposedCards ?? []).map((p, i) => ({
    number: i + 1,
    title: p.title,
    facts: `${p.template} · ${start(p.blockedBy)}`,
    goal: p.goal,
  }));
  const blockers = (card.blockedBy ?? []).map(row);
  const made = (card.madeCards ?? []).map(row);
  const ticket = card.ticket;
  if (proposed.length === 0 && blockers.length === 0 && made.length === 0 && !ticket) return undefined;
  return {
    proposed,
    ...(ticket
      ? { source: { href: cardHref(ticket.cardId), text: `Ticket ${String(ticket.number)} of ${ticket.title}` } }
      : {}),
    blockers,
    made,
  };
}
