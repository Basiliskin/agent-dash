import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { LessonView } from '@agent-board/events';
import type { Lesson } from '../domain/card.js';
import { CardStore } from './ports.js';

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest CQRS routes queries by class; this one needs no data.
export class GetLessonsQuery {}

/** Every lesson, oldest first, with the title of the card it came from. */
@QueryHandler(GetLessonsQuery)
export class GetLessonsHandler implements IQueryHandler<GetLessonsQuery, LessonView[]> {
  constructor(private readonly store: CardStore) {}

  execute(): Promise<LessonView[]> {
    const titles = new Map(this.store.list().map((card) => [card.id, card.title]));
    return Promise.resolve(this.store.lessons().map((lesson) => toLessonView(lesson, titles.get(lesson.cardId) ?? '')));
  }
}

export function toLessonView(lesson: Lesson, cardTitle: string): LessonView {
  const { id, agent, cardId, comment, status, requestedAt, draft } = lesson;
  return { id, agent, cardId, cardTitle, comment, status, requestedAt, ...(draft === undefined ? {} : { draft }) };
}
