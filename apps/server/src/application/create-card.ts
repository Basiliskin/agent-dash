import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardSummaryView } from '@agent-board/events';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { NewCards, type CreateCardInput } from './new-cards.js';

export { DEFAULT_AGENT, type CreateCardInput } from './new-cards.js';

export class CreateCardCommand {
  constructor(readonly input: CreateCardInput) {}
}

/** The user creates a card in Backlog. */
@CommandHandler(CreateCardCommand)
export class CreateCardHandler implements ICommandHandler<CreateCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly newCards: NewCards,
  ) {}

  async execute(command: CreateCardCommand): Promise<CardSummaryView> {
    return toSummaryView(this.cards.save(await this.newCards.change(command.input)));
  }
}
