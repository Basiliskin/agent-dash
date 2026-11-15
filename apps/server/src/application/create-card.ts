import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardSummaryView } from '@agent-board/events';
import { Attachments } from './attachments.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { NewCards, type CreateCardInput } from './new-cards.js';
import type { NewAttachment } from './ports.js';

export { DEFAULT_AGENT, type CreateCardInput } from './new-cards.js';

export class CreateCardCommand {
  constructor(
    readonly input: CreateCardInput,
    /** Files the user added to the goal; every task gets them. */
    readonly attachments: readonly NewAttachment[] = [],
  ) {}
}

/** The user creates a card in Backlog. */
@CommandHandler(CreateCardCommand)
export class CreateCardHandler implements ICommandHandler<CreateCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly newCards: NewCards,
    private readonly attachments: Attachments,
  ) {}

  async execute(command: CreateCardCommand): Promise<CardSummaryView> {
    const made = await this.newCards.change(command.input);
    const { change } = await this.attachments.add(made, command.attachments);
    return toSummaryView(this.cards.save(change));
  }
}
