import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { discardCard } from '../domain/discard.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { ChainPolicy } from './chain-policy.js';

/**
 * The user gives up on a card whose task failed: nothing more runs, nothing is pushed, and the card moves to Done,
 * from where it can be archived or deleted.
 */
export class DiscardCardCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(DiscardCardCommand)
export class DiscardCardHandler implements ICommandHandler<DiscardCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly chain: ChainPolicy,
  ) {}

  execute({ cardId }: DiscardCardCommand): Promise<CardSummaryView> {
    return this.cards.decide(cardId, async () => {
      const card = this.cards.load(cardId);
      const discarding = discardCard(card, this.cards.context());
      // As with an approval: the worktrees go first, so the card is not shown Done while still being decided. The
      // branches stay.
      await this.chain.removeWorktrees(card);
      return toSummaryView(this.cards.save(discarding));
    });
  }
}
