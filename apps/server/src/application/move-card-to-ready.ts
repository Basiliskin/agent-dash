import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { moveCardToReady } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { TaskScheduler } from './task-scheduler.js';

/** The user moves a card to Ready. It starts at once when a slot is free, or waits there for one. */
export class MoveCardToReadyCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(MoveCardToReadyCommand)
export class MoveCardToReadyHandler implements ICommandHandler<MoveCardToReadyCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly scheduler: TaskScheduler,
  ) {}

  execute(command: MoveCardToReadyCommand): Promise<CardSummaryView> {
    return Promise.resolve(command.cardId).then((id) => {
      // A deleted Backlog card is not found: it never starts.
      this.cards.save(moveCardToReady(this.cards.shown(id), this.cards.context()));
      this.scheduler.fill();
      return toSummaryView(this.cards.load(id));
    });
  }
}
