import { describe, expect, it } from 'vitest';
import { archiveCard, deleteCard, onBoard, restoreCard } from './archive.js';
import type { Card } from './card.js';
import { backlogCard, context, laterContext, reviewCard } from './fixtures.test.js';

const done = (): Card => ({ ...reviewCard(), column: 'done' });
const archived = (): Card => archiveCard(done(), context()).card;

describe('archiveCard', () => {
  it('puts a Done card away and records who did it', () => {
    const card = done();
    const ctx = context();
    const change = archiveCard(card, ctx);
    expect(change.card).toEqual({ ...card, away: { kind: 'archived', at: ctx.at } });
    expect(change.events).toEqual([
      { id: 'id-1', type: 'card.archived', at: ctx.at, cardId: card.id, actor: { kind: 'user' } },
    ]);
  });

  it('refuses a card that is not Done', () => {
    expect(() => archiveCard(reviewCard(), context())).toThrow('only Done cards can be, and it is in needs_review');
  });

  it('refuses a card archived or deleted already', () => {
    expect(() => archiveCard(archived(), context())).toThrow('it is archived');
    expect(() => archiveCard(deleteCard(done(), context()).card, context())).toThrow('it is deleted');
  });
});

describe('restoreCard', () => {
  it('puts an archived card back on the Board', () => {
    const change = restoreCard(archived(), laterContext());
    expect(change.card).toEqual(done());
    expect(change.events).toEqual([expect.objectContaining({ type: 'card.restored', actor: { kind: 'user' } })]);
  });

  it('refuses a card that is not archived, deleted ones included', () => {
    expect(() => restoreCard(done(), context())).toThrow('it is not archived');
    expect(() => restoreCard(deleteCard(archived(), context()).card, context())).toThrow('it is not archived');
  });
});

describe('deleteCard', () => {
  it('deletes a Done card on the Board for good', () => {
    const ctx = context();
    const change = deleteCard(done(), ctx);
    expect(change.card.away).toEqual({ kind: 'deleted', at: ctx.at });
    expect(change.events).toEqual([
      expect.objectContaining({
        type: 'card.deleted',
        actor: { kind: 'user' },
        wasArchived: false,
        fromColumn: 'done',
      }),
    ]);
  });

  it('deletes a Backlog card for good, recording that it was in Backlog', () => {
    const card = backlogCard();
    const ctx = context();
    const change = deleteCard(card, ctx);
    expect(change.card).toEqual({ ...card, away: { kind: 'deleted', at: ctx.at } });
    expect(change.events).toEqual([
      {
        id: 'id-1',
        type: 'card.deleted',
        at: ctx.at,
        cardId: card.id,
        actor: { kind: 'user' },
        wasArchived: false,
        fromColumn: 'backlog',
      },
    ]);
  });

  it('refuses a Ready card, since it can start at any moment, and a Running one', () => {
    const ready: Card = { ...backlogCard(), column: 'ready' };
    expect(() => deleteCard(ready, context())).toThrow('only Done and Backlog cards can be, and it is in ready');
    expect(() => deleteCard({ ...ready, column: 'running' }, context())).toThrow('it is in running');
  });

  it('deletes an archived card, saying it was archived', () => {
    const change = deleteCard(archived(), laterContext());
    expect(change.card.away?.kind).toBe('deleted');
    expect(change.events).toEqual([
      expect.objectContaining({ type: 'card.deleted', wasArchived: true, fromColumn: 'done' }),
    ]);
  });

  it('refuses a card in Needs review, and one deleted already', () => {
    expect(() => deleteCard(reviewCard(), context())).toThrow('it is in needs_review');
    expect(() => deleteCard(deleteCard(done(), context()).card, context())).toThrow('deleted already');
    expect(() => deleteCard(deleteCard(backlogCard(), context()).card, context())).toThrow('deleted already');
  });
});

describe('onBoard', () => {
  it('drops whatever put the card away, and leaves a card on the Board as it is', () => {
    expect(onBoard(archived())).toEqual(done());
    expect(onBoard(done())).toEqual(done());
  });
});
