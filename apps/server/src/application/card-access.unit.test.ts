import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import { CardAccess, CardNotFoundError, LessonNotFoundError } from './card-access.js';
import { fakeApp, FixedClock, InMemoryCardStore, RecordingFeed, SequentialIds } from './fakes.test.js';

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

  it('shows a card unless it was deleted for good', () => {
    const { cards } = fakeApp();
    const card = cards.save(
      createCard(
        { title: 't', goal: 'g', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
        cards.context(),
      ),
    );
    expect(cards.shown(card.id)).toBe(card);
    cards.save({ card: { ...card, column: 'done', away: { kind: 'deleted', at: 'T' } }, events: [] });
    expect(() => cards.shown(card.id)).toThrow(CardNotFoundError);
  });

  it('tells listeners of each failed task once its failure is saved', () => {
    const { cards } = fakeApp();
    const card = cards.save(
      createCard(
        { title: 't', goal: 'g', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
        cards.context(),
      ),
    );
    const failed: string[] = [];
    cards.onTaskFailed((cardId, taskId) => failed.push(`${cardId}/${taskId}`));
    const base = { at: 'T', cardId: card.id, actor: { kind: 'server' }, taskId: 't1', agent: 'builder' } as const;
    cards.save({
      card,
      events: [
        { ...base, id: 'e1', type: 'task.failed', from: 'running', to: 'failed', reason: { kind: 'no_report' } },
        { ...base, id: 'e2', type: 'task.cancelled', actor: { kind: 'user' }, from: 'pending', to: 'cancelled' },
      ],
    });
    expect(failed).toEqual([`${card.id}/t1`]);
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

  it('runs one decision on a card at a time, and the next once the first has settled', async () => {
    const { cards } = fakeApp();
    let finish: (value: string) => void = () => undefined;
    const first = cards.decide('c1', () => new Promise<string>((resolve) => (finish = resolve)));
    await expect(cards.decide('c1', () => Promise.resolve('again'))).rejects.toThrow(
      'Card c1 is already being decided; wait for it to finish',
    );
    expect(await cards.decide('c2', () => Promise.resolve('other'))).toBe('other');
    finish('done');
    expect(await first).toBe('done');
    await expect(cards.decide('c1', () => Promise.reject(new Error('push')))).rejects.toThrow('push');
    expect(await cards.decide('c1', () => Promise.resolve('later'))).toBe('later');
  });

  it('starts no kind of card at once until it is told how to read projects, and then as each project says', async () => {
    const lone = new CardAccess(new InMemoryCardStore(), new FixedClock(), new SequentialIds(), new RecordingFeed());
    const work = { kind: 'repo', repoPath: '/r' } as const;
    const tasks = [{ agent: 'builder', title: 'B' }];
    const saved = lone.save(createCard({ title: 't', goal: 'g', work, projectId: 'p1', tasks }, lone.context()));
    expect(saved.column).toBe('backlog');
    expect(lone.startsAtOnce(saved, 'own')).toBe(false);
    const { cards, projects } = fakeApp();
    const project = await projects.create({ name: 'shop', description: '', folder: '/r' });
    projects.setReadyAtOnce(project.id, ['own']);
    expect(cards.startsAtOnce({ projectId: project.id }, 'own')).toBe(true);
    expect(cards.startsAtOnce({ projectId: project.id }, 'issue')).toBe(false);
    expect(cards.startsAtOnce({}, 'own')).toBe(false);
  });
});
