import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { TaskLauncher } from './task-launcher.js';

/** The user moves a card to Ready, which starts its first task straight away. */
export class MoveCardToReadyCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(MoveCardToReadyCommand)
export class MoveCardToReadyHandler implements ICommandHandler<MoveCardToReadyCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly launcher: TaskLauncher,
  ) {}

  async execute(command: MoveCardToReadyCommand): Promise<CardSummaryView> {
    const ready = this.cards.save(moveCardToReady(this.cards.load(command.cardId), this.cards.context()));
    return toSummaryView(await this.start(ready));
  }

  private async start(card: Card): Promise<Card> {
    const task = nextTask(card);
    const prepared = await this.launcher.prepare(card, task, this.cards.newId());
    const running = this.cards.save(startCard(card, prepared.workspace, this.cards.context()));
    this.launcher.run(card, task, prepared);
    return running;
  }
}
