import { DomainError, USER, type Card, type Change, type EventContext } from './card.js';

/** Done → archived: the card leaves the Board for the Archive page. Its pull request is left as it is. */
export function archiveCard(card: Card, ctx: EventContext): Change {
  requireDoneOnBoard(card, 'archive');
  return {
    card: { ...card, away: { kind: 'archived', at: ctx.at } },
    events: [{ id: ctx.nextId(), type: 'card.archived', at: ctx.at, cardId: card.id, actor: USER }],
  };
}

/** Archived → back on the Board's Done list. */
export function restoreCard(card: Card, ctx: EventContext): Change {
  if (card.away?.kind !== 'archived') throw new DomainError(`Cannot restore card ${card.id}: it is not archived`);
  return {
    card: onBoard(card),
    events: [{ id: ctx.nextId(), type: 'card.restored', at: ctx.at, cardId: card.id, actor: USER }],
  };
}

/**
 * A Done card, on the Board or archived, is deleted for good: it shows nowhere and cannot be restored. Its row and
 * events stay, so the event log is never rewritten.
 */
export function deleteCard(card: Card, ctx: EventContext): Change {
  if (card.away?.kind === 'deleted') throw new DomainError(`Card ${card.id} is deleted already`);
  requireDone(card, 'delete');
  return {
    card: { ...card, away: { kind: 'deleted', at: ctx.at } },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.deleted',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        wasArchived: card.away?.kind === 'archived',
      },
    ],
  };
}

/** The card without `away`: on the Board again, restored or reopened. */
export function onBoard(card: Card): Card {
  const rest: { -readonly [K in keyof Card]: Card[K] } = { ...card };
  delete rest.away;
  return rest;
}

function requireDoneOnBoard(card: Card, action: string): void {
  if (card.away !== undefined) throw new DomainError(`Cannot ${action} card ${card.id}: it is ${card.away.kind}`);
  requireDone(card, action);
}

function requireDone(card: Card, action: string): void {
  if (card.column !== 'done') {
    throw new DomainError(`Cannot ${action} card ${card.id}: only Done cards can be, and it is in ${card.column}`);
  }
}
