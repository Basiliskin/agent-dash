import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { raiseCostLimit } from '../domain/cost.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { CardCost } from './chain-policy.js';

/** The user lets one card spend more than it may now, so a send-back can run again after the card hit its limit. */
export class RaiseCostLimitCommand {
  constructor(
    readonly cardId: CardId,
    readonly limitUsd: number,
  ) {}
}

@CommandHandler(RaiseCostLimitCommand)
export class RaiseCostLimitHandler implements ICommandHandler<RaiseCostLimitCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly cost: CardCost,
  ) {}

  execute({ cardId, limitUsd }: RaiseCostLimitCommand): Promise<CardSummaryView> {
    // A decision, so it never races a send-back that reads the limit.
    return this.cards.decide(cardId, () => {
      const card = this.cards.shown(cardId);
      const change = raiseCostLimit(card, limitUsd, this.cost.limitFor(card), this.cards.context());
      return Promise.resolve(toSummaryView(this.cards.save(change)));
    });
  }
}
