import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import { CardAccess, CardNotFoundError, LessonNotFoundError } from './card-access.js';
import { fakeApp } from './fakes.test.js';

describe(CardAccess.name, () => {
  it('loads a stored card and refuses an unknown id', () => {
    const { cards } = fakeApp();
    const saved = cards.save(
      createCard(
        {
          title: 't',
          goal: 'g',
          work: { kind: 'repo', repoPath: '/r' },
          tasks: [{ agent: 'builder', title: 'Build' }],
        },
        cards.context(),
      ),
    );
    expect(cards.load(saved.id)).toBe(saved);
    expect(() => cards.load('missing')).toThrow(CardNotFoundError);
    expect(() => cards.load('missing')).toThrow('Card missing not found');
  });

  it('finds a lesson by id and refuses an unknown one', () => {
    const { cards } = fakeApp();
    const card = cards.save(
      createCard(
        { title: 't', goal: 'g', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
        cards.context(),
      ),
    );
    const lesson = {
      id: 'l1',
      cardId: card.id,
      taskId: 't',
      agent: 'builder',
      comment: 'c',
      status: 'drafting',
      requestedAt: 'now',
    } as const;
    cards.save({ card, events: [], lessons: [lesson] });
    expect(cards.lesson('l1')).toEqual(lesson);
    expect(() => cards.lesson('l2')).toThrow(LessonNotFoundError);
    expect(() => cards.lesson('l2')).toThrow('Lesson l2 not found');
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
        {
          title: 't',
          goal: 'g',
          work: { kind: 'repo', repoPath: '/r' },
          tasks: [{ agent: 'builder', title: 'Build' }],
        },
        cards.context(),
      ),
    );
    expect(store.events.map((e) => e.type)).toEqual(['card.created']);
    expect(cards.all()).toEqual([card]);
    expect(cards.history(card.id).map((e) => e.type)).toEqual(['card.created']);
    expect(feed.published).toEqual([{ cardId: card.id, item: { type: 'card_changed', column: 'backlog' } }]);
  });
});
