import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { editCard, type CardText } from '../domain/edit-card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';

/** The user changes a queued card's title and goal before it starts. */
export class EditCardCommand {
  constructor(
    readonly cardId: CardId,
    readonly text: CardText,
  ) {}
}

@CommandHandler(EditCardCommand)
export class EditCardHandler implements ICommandHandler<EditCardCommand, CardSummaryView> {
  constructor(private readonly cards: CardAccess) {}

  execute({ cardId, text }: EditCardCommand): Promise<CardSummaryView> {
    // A decision, so it never races another decision on the same card.
    return this.cards.decide(cardId, () =>
      Promise.resolve(toSummaryView(this.cards.save(editCard(this.cards.shown(cardId), text, this.cards.context())))),
    );
  }
}
