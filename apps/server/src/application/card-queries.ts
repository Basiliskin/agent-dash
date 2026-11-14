import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { CardDetailView, CardId, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { rejectsTo } from '../domain/review.js';
import { CardAccess } from './card-access.js';
import { ChainPolicy } from './chain-policy.js';
import { cardTrace } from './card-trace.js';
import { toDetailView, toSummaryView } from './card-views.js';
import { CardStore, SessionLog, WorkFolders } from './ports.js';
import { TaskWatch } from './task-watch.js';

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest CQRS routes queries by class; this one needs no data.
export class GetBoardQuery {}

@QueryHandler(GetBoardQuery)
export class GetBoardHandler implements IQueryHandler<GetBoardQuery, CardSummaryView[]> {
  constructor(
    private readonly store: CardStore,
    private readonly watch: TaskWatch,
  ) {}

  execute(): Promise<CardSummaryView[]> {
    return Promise.resolve(
      this.store.list().map((card) => {
        const flag = this.watch.flag(card);
        return { ...toSummaryView(card), ...(flag === undefined ? {} : { flag }) };
      }),
    );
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
    private readonly chain: ChainPolicy,
    private readonly folders: WorkFolders,
  ) {}

  async execute(query: GetCardQuery): Promise<CardDetailView> {
    const canChangeFiles = await this.chain.canChangeFiles();
    const card = this.cards.load(query.cardId);
    const to = rejectsTo(card, canChangeFiles);
    return toDetailView(card, this.log.listForCard(card.id), {
      ...(to === undefined ? {} : { rejectsTo: to }),
      ...(card.work.kind === 'general' ? { folder: this.folders.pathFor(card.id) } : {}),
    });
  }
}

export class GetCardTraceQuery {
  constructor(readonly cardId: CardId) {}
}

/** How a card got where it is: its events and its sessions' results, in order. */
@QueryHandler(GetCardTraceQuery)
export class GetCardTraceHandler implements IQueryHandler<GetCardTraceQuery, TraceEntryView[]> {
  constructor(
    private readonly cards: CardAccess,
    private readonly store: CardStore,
    private readonly log: SessionLog,
  ) {}

  execute(query: GetCardTraceQuery): Promise<TraceEntryView[]> {
    return Promise.resolve(query.cardId).then((id) => {
      const card = this.cards.load(id);
      return cardTrace(card, this.store.history(id), this.log.listForCard(id));
    });
  }
}
