import { Injectable } from '@nestjs/common';
import type { BacklogCardKind, BoardEvent, CardId, LiveItem, ProjectId, TaskId } from '@agent-board/events';
import {
  DomainError,
  type Card,
  type Change,
  type EventContext,
  type FailureAnalysis,
  type Lesson,
} from '../domain/card.js';
import { byAuto } from '../domain/auto.js';
import type { Project } from '../domain/project.js';
import { readyAtOnce } from '../domain/ready-at-once.js';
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
  /** Cards whose review decision is still under way, such as a slow push. */
  private readonly deciding = new Set<CardId>();
  private readonly savedListeners: ((change: Change) => void)[] = [];
  /** Cards on which Auto is making the user's decision now: the decision's events say so. */
  private readonly byAuto = new Set<CardId>();
  /** Reads a card's project, for its Backlog setting; `Projects` hands it over at start. */
  private projectOf: (id: ProjectId) => Project | undefined = () => undefined;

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

  /** The card as the user may see it: a card deleted for good is not found. */
  shown(id: CardId): Card {
    const card = this.load(id);
    if (card.away?.kind === 'deleted') throw new CardNotFoundError(id);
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

  /**
   * Runs one review decision on the card at a time: a second approve, stop or reject while the first still pushes
   * is refused, rather than racing it.
   */
  async decide<T>(id: CardId, decision: () => Promise<T>): Promise<T> {
    if (this.deciding.has(id)) throw new DomainError(`Card ${id} is already being decided; wait for it to finish`);
    this.deciding.add(id);
    try {
      return await decision();
    } finally {
      this.deciding.delete(id);
    }
  }

  /**
   * Runs Auto's decision on the card: the approval, send-back, answers or update it saves are marked as Auto's.
   * Every decision goes through `decide`, so no decision of the user's can be saved while this runs.
   */
  async asAuto<T>(id: CardId, decision: () => Promise<T>): Promise<T> {
    this.byAuto.add(id);
    try {
      return await decision();
    } finally {
      this.byAuto.delete(id);
    }
  }

  context(): EventContext {
    return { at: this.clock.now(), nextId: () => this.ids.next() };
  }

  newId(): string {
    return this.ids.next();
  }

  /**
   * How to read a card's project. Every new card is saved here, however it was made, so a card of a kind its project
   * starts at once is moved to Ready in the save that makes it.
   */
  readProjectsWith(projectOf: (id: ProjectId) => Project | undefined): void {
    this.projectOf = projectOf;
  }

  /** Whether the card's project moves new cards of this kind to Ready as soon as they are made. */
  startsAtOnce(card: Pick<Card, 'projectId'>, kind: BacklogCardKind): boolean {
    const project = card.projectId === undefined ? undefined : this.projectOf(card.projectId);
    return project?.readyAtOnce.includes(kind) === true;
  }

  /** Calls `listener` with each change once it is saved, such as a task's failure. */
  onSaved(listener: (change: Change) => void): void {
    this.savedListeners.push(listener);
  }

  /**
   * Calls `listener` with each failed task once its failure is saved. Every failure goes through a save: a session's
   * end, a setup failure, or a second interruption at start.
   */
  onTaskFailed(listener: (cardId: CardId, taskId: TaskId) => void): void {
    this.onSaved((change) => {
      for (const event of change.events) if (event.type === 'task.failed') listener(event.cardId, event.taskId);
    });
  }

  save(change: Change): Card {
    const marked = this.marked(change);
    this.store.save(marked);
    this.announce(marked);
    return marked.card;
  }

  /** Saves the changes in one transaction, then announces each as `save` does. */
  saveAll(changes: readonly Change[]): void {
    const marked = changes.map((change) => this.marked(change));
    this.store.saveAll(marked);
    for (const change of marked) this.announce(change);
  }

  private marked(change: Change): Change {
    const ready = readyAtOnce(change, this.projectOf, this.context());
    return byAuto(ready, this.byAuto.has(change.card.id));
  }

  /** Tells the card's live viewers something that is not a saved change, such as new session lines. */
  publish(cardId: CardId, item: LiveItem): void {
    this.feed.publish(cardId, item);
  }

  /** Tells the card's live viewers, then every `onSaved` listener. */
  private announce(change: Change): void {
    this.feed.publish(change.card.id, { type: 'card_changed', column: change.card.column });
    for (const listener of this.savedListeners) listener(change);
  }

  /** Every failure analysis, oldest first. */
  analyses(): FailureAnalysis[] {
    return this.store.analyses();
  }
}
