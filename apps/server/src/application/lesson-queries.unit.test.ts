import { describe, expect, it } from 'vitest';
import type { Lesson } from '../domain/card.js';
import { finishedChain } from '../domain/fixtures.test.js';
import { fakeApp } from './fakes.test.js';
import { GetLessonsHandler, GetLessonsQuery, toLessonView } from './lesson-queries.js';

const lesson = (id: string, cardId: string): Lesson => ({
  id,
  cardId,
  taskId: 't',
  agent: 'builder',
  comment: 'Run the tests',
  status: 'drafting',
  requestedAt: '2026-11-13T10:00:00.000Z',
});

describe('toLessonView', () => {
  it('shows a lesson with its card’s title, leaving out the task and handoff note it keeps for drafting', () => {
    const view = toLessonView(
      { ...lesson('l1', 'c'), handoffNote: { done: 'd', found: 'f', left: 'l', risks: 'r' } },
      'Hello',
    );
    expect(view).toEqual({
      id: 'l1',
      agent: 'builder',
      cardId: 'c',
      cardTitle: 'Hello',
      comment: 'Run the tests',
      status: 'drafting',
      requestedAt: '2026-11-13T10:00:00.000Z',
    });
  });
});

describe(GetLessonsHandler.name, () => {
  it('lists every lesson, oldest first, with the title of the card it came from', async () => {
    const { store } = fakeApp();
    const card = finishedChain();
    const draft = { kind: 'no_change', reason: 'Card only.', costUsd: 0.002 } as const;
    store.save({
      card,
      events: [],
      lessons: [{ ...lesson('l1', card.id), status: 'no_change', draft }, lesson('l2', 'gone')],
    });
    expect(new GetLessonsQuery()).toBeInstanceOf(GetLessonsQuery);
    expect(await new GetLessonsHandler(store).execute()).toEqual([
      {
        id: 'l1',
        agent: 'builder',
        cardId: card.id,
        cardTitle: card.title,
        comment: 'Run the tests',
        status: 'no_change',
        requestedAt: '2026-11-13T10:00:00.000Z',
        draft,
      },
      {
        id: 'l2',
        agent: 'builder',
        cardId: 'gone',
        cardTitle: '',
        comment: 'Run the tests',
        status: 'drafting',
        requestedAt: '2026-11-13T10:00:00.000Z',
      },
    ]);
  });
});
