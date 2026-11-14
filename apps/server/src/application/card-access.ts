import { Injectable } from '@nestjs/common';
import type { BoardEvent, CardId } from '@agent-board/events';
import type { Card, Change, EventContext, Lesson } from '../domain/card.js';
import { CardStore, Clock, IdGenerator, LiveFeed } from './ports.js';

/** No card has this id. */
export class CardNotFoundError extends Error {
  override readonly name = 'CardNotFoundError';
  constructor(readonly cardId: CardId) {
    super(`Card ${cardId} not found`);
  }
}

/** No lesson has this id. */
export class LessonNotFoundError extends Error {
  override readonly name = 'LessonNotFoundError';
  constructor(readonly lessonId: string) {
    super(`Lesson ${lessonId} not found`);
  }
}

/** Loads cards, stamps changes with time and ids, saves them and tells live viewers. */
@Injectable()
export class CardAccess {
  constructor(
    private readonly store: CardStore,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly feed: LiveFeed,
  ) {}

  load(id: CardId): Card {
    const card = this.store.get(id);
    if (!card) throw new CardNotFoundError(id);
    return card;
  }

  lesson(id: string): Lesson {
    const lesson = this.store.lessons().find((l) => l.id === id);
    if (!lesson) throw new LessonNotFoundError(id);
    return lesson;
  }

  /** The card's events, oldest first. */
  history(id: CardId): BoardEvent[] {
    return this.store.history(id);
  }

  /** Every card, in the order they were created. */
  all(): Card[] {
    return this.store.list();
  }

  context(): EventContext {
    return { at: this.clock.now(), nextId: () => this.ids.next() };
  }

  newId(): string {
    return this.ids.next();
  }

  save(change: Change): Card {
    this.store.save(change);
    this.feed.publish(change.card.id, { type: 'card_changed', column: change.card.column });
    return change.card;
  }
}
