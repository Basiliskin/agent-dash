import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import { CardAccess, CardNotFoundError } from './card-access.js';
import { fakeApp } from './fakes.test.js';

describe(CardAccess.name, () => {
  it('loads a stored card and refuses an unknown id', () => {
    const { cards } = fakeApp();
    const saved = cards.save(
      createCard(
        { title: 't', goal: 'g', repoPath: '/r', tasks: [{ agent: 'builder', title: 'Build' }] },
        cards.context(),
      ),
    );
    expect(cards.load(saved.id)).toBe(saved);
    expect(() => cards.load('missing')).toThrow(CardNotFoundError);
    expect(() => cards.load('missing')).toThrow('Card missing not found');
  });

  it('stamps changes with the clock and fresh ids', () => {
    const { cards } = fakeApp();
    const ctx = cards.context();
    expect(ctx.at).toBe('2026-11-13T10:00:00.000Z');
    expect([ctx.nextId(), cards.newId()]).toEqual(['id-1', 'id-2']);
  });

  it('saves the change with its events and tells live viewers the column', () => {
    const { cards, store, feed } = fakeApp();
    const card = cards.save(
      createCard(
        { title: 't', goal: 'g', repoPath: '/r', tasks: [{ agent: 'builder', title: 'Build' }] },
        cards.context(),
      ),
    );
    expect(store.events.map((e) => e.type)).toEqual(['card.created']);
    expect(cards.all()).toEqual([card]);
    expect(feed.published).toEqual([{ cardId: card.id, item: { type: 'card_changed', column: 'backlog' } }]);
  });
});
