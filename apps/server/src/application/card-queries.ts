import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { CardDetailView, CardId, CardSummaryView } from '@agent-board/events';
import { CardAccess } from './card-access.js';
import { toDetailView, toSummaryView } from './card-views.js';
import { CardStore, SessionLog } from './ports.js';

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest CQRS routes queries by class; this one needs no data.
export class GetBoardQuery {}

@QueryHandler(GetBoardQuery)
export class GetBoardHandler implements IQueryHandler<GetBoardQuery, CardSummaryView[]> {
  constructor(private readonly store: CardStore) {}

  execute(): Promise<CardSummaryView[]> {
    return Promise.resolve(this.store.list().map(toSummaryView));
  }
}

export class GetCardQuery {
  constructor(readonly cardId: CardId) {}
}

@QueryHandler(GetCardQuery)
export class GetCardHandler implements IQueryHandler<GetCardQuery, CardDetailView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
  ) {}

  execute(query: GetCardQuery): Promise<CardDetailView> {
    // Run inside the promise so a missing card rejects rather than throwing synchronously.
    return Promise.resolve(query.cardId).then((id) => {
      const card = this.cards.load(id);
      return toDetailView(card, this.log.listForCard(card.id));
    });
  }
}
