import type { BoardEvent, CardDetailView, TicketCardView, TicketLink } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { isCleared } from '../domain/ticket-cards.js';

/**
 * What a card page shows of ticket cards: the cards its last task proposed, the card a ticket card was made from and
 * the cards that block it, and the ticket cards approving it made. Deleted cards are left out. Proposed findings wait
 * in Backlog unless `findingsStart`: the card's project starts auditor findings at once.
 */
export function ticketsOf(
  card: Card,
  cards: ReadonlyMap<string, Card>,
  findingsStart = false,
): Pick<CardDetailView, 'proposedCards' | 'proposedCardsWait' | 'ticket' | 'blockedBy' | 'madeCards'> {
  const source = card.ticket && shown(cards.get(card.ticket.cardId));
  const blockers = (card.blockedBy ?? []).flatMap((id) => listed(cards.get(id)));
  const made = [...cards.values()].filter((c) => c.ticket?.cardId === card.id).flatMap(listed);
  return {
    ...proposedOf(card, findingsStart),
    ...(card.ticket && source
      ? { ticket: { cardId: source.id, title: source.title, number: card.ticket.number } }
      : {}),
    ...(blockers.length === 0 ? {} : { blockedBy: blockers }),
    ...(made.length === 0 ? {} : { madeCards: made }),
  };
}

/** The cards the card's last task proposed, and whether they will wait in Backlog once made. */
function proposedOf(card: Card, findingsStart: boolean): Pick<CardDetailView, 'proposedCards' | 'proposedCardsWait'> {
  const proposal = card.cardsProposal;
  if (!proposal) return {};
  const wait = proposal.wait === true && !findingsStart;
  return { proposedCards: [...proposal.cards], ...(wait ? { proposedCardsWait: true as const } : {}) };
}

/** The titles of the cards a Backlog ticket card still waits on; none once it has left Backlog. */
export function waitsOn(card: Card, cards: ReadonlyMap<string, Card>): string[] {
  if (card.column !== 'backlog') return [];
  return (card.blockedBy ?? []).flatMap((id) => {
    const blocker = shown(cards.get(id));
    return blocker && !isCleared(blocker) ? [blocker.title] : [];
  });
}

function shown(card: Card | undefined): Card | undefined {
  return card?.away?.kind === 'deleted' ? undefined : card;
}

function listed(card: Card | undefined): TicketCardView[] {
  const now = shown(card);
  return now ? [{ cardId: now.id, title: now.title, column: now.column, cleared: isCleared(now) }] : [];
}

/** The trace line of the cards a task proposed. */
export function proposedCardsLine(event: Extract<BoardEvent, { type: 'chain.cards_proposed' }>): string {
  const titles = event.cards.map((c, i) => `${String(i + 1)}. ${c.title}`).join('; ');
  const where = event.wait ? ' in Backlog' : '';
  return `Proposed ${String(event.cards.length)} card(s), made${where} when you approve: ${titles}`;
}

/** The trace line of an approval: the pull request it opened, and the ticket cards it made. */
export function approvedLine(event: Extract<BoardEvent, { type: 'card.approved' }>): string {
  const pr = event.pullRequestUrl === undefined ? 'Approved' : `Approved; pull request ${event.pullRequestUrl}`;
  const made = event.madeCards ?? [];
  return made.length === 0 ? pr : `${pr}; made ${String(made.length)} card(s): ${made.join(', ')}`;
}

/** Where a ticket card came from, for the trace's "Created" line, and the cards that block it. */
export function ticketMadeBy(event: Extract<BoardEvent, { type: 'card.created' }> & { ticket: TicketLink }): string {
  const blocked = event.blockedBy === undefined ? '' : `, blocked by ${event.blockedBy.join(', ')}`;
  return ` from card ${event.ticket.cardId} (card ${String(event.ticket.number)} of its list)${blocked}`;
}
