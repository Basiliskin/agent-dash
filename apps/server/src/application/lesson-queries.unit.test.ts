import { describe, expect, it } from 'vitest';
import type { Lesson } from '../domain/card.js';
import { finishedChain } from '../domain/fixtures.test.js';
import { fakeApp } from './fakes.test.js';
import { GetLessonsHandler, GetLessonsQuery } from './lesson-queries.js';

const lesson = (id: string, cardId: string): Lesson => ({
  id,
  cardId,
  taskId: 't',
  agent: 'builder',
  comment: 'Run the tests',
  status: 'drafting',
  requestedAt: '2026-11-13T10:00:00.000Z',
});

describe(GetLessonsHandler.name, () => {
  it('lists every lesson, oldest first, with the title of the card it came from', async () => {
    const { store } = fakeApp();
    const card = finishedChain();
    store.save({ card, events: [], lessons: [lesson('l1', card.id), lesson('l2', 'gone')] });
    expect(new GetLessonsQuery()).toBeInstanceOf(GetLessonsQuery);
    expect(await new GetLessonsHandler(store).execute()).toEqual([
      {
        id: 'l1',
        agent: 'builder',
        cardId: card.id,
        cardTitle: card.title,
        comment: 'Run the tests',
        status: 'drafting',
        requestedAt: '2026-11-13T10:00:00.000Z',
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
