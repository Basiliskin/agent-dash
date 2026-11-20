import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { editCard, type CardText } from '../domain/edit-card.js';
import { Attachments } from './attachments.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import type { NewAttachment } from './ports.js';

/** The user changes a queued card's title and goal before it starts, and may add files to the goal. */
export class EditCardCommand {
  constructor(
    readonly cardId: CardId,
    readonly text: CardText,
    /** Files added to the goal; every task gets them, as it does the ones the card was created with. */
    readonly attachments: readonly NewAttachment[] = [],
  ) {}
}

@CommandHandler(EditCardCommand)
export class EditCardHandler implements ICommandHandler<EditCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly attachments: Attachments,
  ) {}

  execute({ cardId, text, attachments }: EditCardCommand): Promise<CardSummaryView> {
    // A decision, so it never races another decision on the same card.
    return this.cards.decide(cardId, async () => {
      const edited = editCard(this.cards.shown(cardId), text, this.cards.context());
      const { change } = await this.attachments.add(edited, attachments);
      return toSummaryView(this.cards.save(change));
    });
  }
}
