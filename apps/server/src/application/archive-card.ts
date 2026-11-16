import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { archiveCard, deleteCard, restoreCard } from '../domain/archive.js';
import type { Card, Change, EventContext } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';

/** The user puts a Done card away: it moves from the Board to the Archive page. */
export class ArchiveCardCommand {
  constructor(readonly cardId: CardId) {}
}

/** The user brings an archived card back to the Board. */
export class RestoreCardCommand {
  constructor(readonly cardId: CardId) {}
}

/** The user deletes a Done or Backlog card for good, from the Board, a card's page or the Archive page. */
export class DeleteCardCommand {
  constructor(readonly cardId: CardId) {}
}

/** Runs one of the three as a decision, so it never races a merge or update of the same card. */
function decide(cards: CardAccess, cardId: CardId, change: (card: Card, ctx: EventContext) => Change) {
  return cards.decide(cardId, () =>
    Promise.resolve(toSummaryView(cards.save(change(cards.shown(cardId), cards.context())))),
  );
}

@CommandHandler(ArchiveCardCommand)
export class ArchiveCardHandler implements ICommandHandler<ArchiveCardCommand, CardSummaryView> {
  constructor(private readonly cards: CardAccess) {}

  execute({ cardId }: ArchiveCardCommand): Promise<CardSummaryView> {
    return decide(this.cards, cardId, archiveCard);
  }
}

@CommandHandler(RestoreCardCommand)
export class RestoreCardHandler implements ICommandHandler<RestoreCardCommand, CardSummaryView> {
  constructor(private readonly cards: CardAccess) {}

  execute({ cardId }: RestoreCardCommand): Promise<CardSummaryView> {
    return decide(this.cards, cardId, restoreCard);
  }
}

@CommandHandler(DeleteCardCommand)
export class DeleteCardHandler implements ICommandHandler<DeleteCardCommand, CardSummaryView> {
  constructor(private readonly cards: CardAccess) {}

  execute({ cardId }: DeleteCardCommand): Promise<CardSummaryView> {
    return decide(this.cards, cardId, deleteCard);
  }
}
