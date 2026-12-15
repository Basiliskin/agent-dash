import { describe, expect, it } from 'vitest';
import { createCard, type Card } from '../domain/card.js';
import { fakeApp } from './fakes.test.js';
import { approvedLine, proposedCardsLine, ticketMadeBy, ticketsOf, waitsOn } from './ticket-views.js';

const CUT = [{ agent: 'investigator', title: 'Cut the spec' }];

describe('ticketsOf and waitsOn', () => {
  it('lists nothing for a card with no ticket parts, and no wait outside Backlog', () => {
    const app = fakeApp();
    const card = app.cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'general' }, tasks: CUT }, app.cards.context()),
    );
    expect(ticketsOf(card, new Map())).toEqual({});
    const findings = { taskId: 't', agent: 'auditor', eventId: 'e', cards: [], wait: true as const };
    expect(ticketsOf({ ...card, cardsProposal: findings }, new Map())).toEqual({
      proposedCards: [],
      proposedCardsWait: true,
    });
    expect(ticketsOf({ ...card, cardsProposal: findings }, new Map(), true)).toEqual({ proposedCards: [] });
    expect(waitsOn({ ...card, column: 'ready', blockedBy: ['x'] }, new Map())).toEqual([]);
    expect(waitsOn({ ...card, blockedBy: ['gone'] }, new Map())).toEqual([]);
    const deleted: Card = { ...card, id: 'del', away: { kind: 'deleted', at: 't' } };
    const cleared: Card = { ...card, id: 'ok', column: 'done' };
    const open: Card = { ...card, id: 'open', title: 'Open' };
    const all = new Map([deleted, cleared, open].map((c) => [c.id, c]));
    const waiting: Card = { ...card, blockedBy: ['del', 'ok', 'open'] };
    expect(waitsOn(waiting, all)).toEqual(['Open']);
    expect(ticketsOf(waiting, all).blockedBy?.map((c) => [c.cardId, c.cleared])).toEqual([
      ['ok', true],
      ['open', false],
    ]);
  });

  it('words the trace lines', () => {
    const base = { id: 'e', at: 't', cardId: 'c' };
    expect(
      approvedLine({
        ...base,
        type: 'card.approved',
        actor: { kind: 'user' },
        from: 'needs_review',
        to: 'done',
        pullRequestUrl: 'u',
      }),
    ).toBe('Approved; pull request u');
    const cards = [{ title: 'A', goal: 'G', template: 'build', blockedBy: [] }];
    const actor = { kind: 'agent', agent: 'x', taskId: 't' } as const;
    expect(proposedCardsLine({ ...base, type: 'chain.cards_proposed', actor, taskId: 't', cards })).toBe(
      'Proposed 1 card(s), made when you approve: 1. A',
    );
    expect(proposedCardsLine({ ...base, type: 'chain.cards_proposed', actor, taskId: 't', cards, wait: true })).toBe(
      'Proposed 1 card(s), made in Backlog when you approve: 1. A',
    );
    const ticket = { cardId: 's', taskId: 't', number: 1 };
    const created = { ...base, type: 'card.created', actor: { kind: 'server' }, title: 'A', goal: 'G', tasks: [] };
    expect(ticketMadeBy({ ...created, ticket } as Parameters<typeof ticketMadeBy>[0])).toBe(
      ' from card s (card 1 of its list)',
    );
  });
});
