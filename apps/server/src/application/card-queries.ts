import { Injectable } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { CardDetailView, CardId, CardTileView, TraceEntryView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { cardSpendUsd } from '../domain/cost.js';
import { readyQueue, waitingForProject } from '../domain/scheduling.js';
import { rejectsTo } from '../domain/review.js';
import { CardAccess } from './card-access.js';
import { ChainPolicy } from './chain-policy.js';
import { cardTrace } from './card-trace.js';
import { reviewOf, toDetailView, toTileView } from './card-views.js';
import { withNoChanges } from './no-changes-view.js';
import { preventionOf } from './prevention-views.js';
import { ticketsOf, waitsOn } from './ticket-views.js';
import { CardStore, SessionLog, WorkFolders } from './ports.js';
import { SchedulingSettings } from './task-scheduler.js';
import { TaskWatch } from './task-watch.js';

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest CQRS routes queries by class; this one needs no data.
export class GetBoardQuery {}

/** What the Board's list reads together: the cards, and the limits that say which Ready cards wait for their project. */
@Injectable()
export class BoardReads {
  constructor(
    readonly cards: CardStore,
    readonly limits: SchedulingSettings,
  ) {}
}

@QueryHandler(GetBoardQuery)
export class GetBoardHandler implements IQueryHandler<GetBoardQuery, CardTileView[]> {
  protected readonly store: CardStore;
  private readonly limits: SchedulingSettings;

  constructor(
    reads: BoardReads,
    private readonly watch: TaskWatch,
    private readonly log: SessionLog,
    private readonly chain: ChainPolicy,
  ) {
    this.store = reads.cards;
    this.limits = reads.limits;
  }

  /** The cards on the Board: every card but those archived or deleted. */
  async execute(): Promise<CardTileView[]> {
    const canChangeFiles = await this.chain.canChangeFiles();
    const all = this.store.list();
    const cards = all.filter((card) => card.away === undefined);
    const queue = readyQueue(cards).map((c) => c.id);
    const byId = new Map(all.map((c) => [c.id, c]));
    const held = waitingForProject(cards, this.limits.projects);
    return Promise.all(
      cards.map(async (card) =>
        this.tile(
          card,
          canChangeFiles,
          {
            place: queue.indexOf(card.id) + 1,
            held: held.has(card.id),
            noChanges: await this.chain.madeNoChanges(card),
          },
          waitsOn(card, byId),
        ),
      ),
    );
  }

  protected async tiles(cards: readonly Card[]): Promise<CardTileView[]> {
    const canChangeFiles = await this.chain.canChangeFiles();
    return cards.map((card) => this.tile(card, canChangeFiles, { place: 0, held: false, noChanges: false }, []));
  }

  /**
   * `state` is the card's place in the Ready queue, 0 when it is not there, whether its project's limit holds it, and
   * whether its agents committed nothing.
   */
  private tile(
    card: Card,
    canChangeFiles: (agent: string) => boolean,
    state: { readonly place: number; readonly held: boolean; readonly noChanges: boolean },
    waits: readonly string[],
  ): CardTileView {
    const queuePlace = state.place;
    const tile = toTileView(card, {
      ...(queuePlace > 0 ? { queuePlace } : {}),
      ...(state.held ? { projectFull: true } : {}),
      ...(waits.length > 0 ? { waitsOn: [...waits] } : {}),
      history: this.store.history(card.id),
      costUsd: cardSpendUsd(this.log.resultsForCard(card.id)),
      costLimitUsd: this.chain.costLimitUsd(card),
      rejectsTo: rejectsTo(card, canChangeFiles),
      canChangeFiles,
      glance: this.watch.glance(card),
    });
    return state.noChanges && tile.review ? { ...tile, review: withNoChanges(card, tile.review) } : tile;
  }
}

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest CQRS routes queries by class; this one needs no data.
export class GetArchiveQuery {}

/** The Archive page: archived cards, the most recently archived first. Deleted cards show nowhere. */
@QueryHandler(GetArchiveQuery)
export class GetArchiveHandler extends GetBoardHandler {
  override async execute(): Promise<CardTileView[]> {
    const archived = this.store
      .list()
      .flatMap((card) => (card.away?.kind === 'archived' ? [{ card, at: card.away.at }] : []))
      .sort((a, b) => b.at.localeCompare(a.at));
    return this.tiles(archived.map(({ card }) => card));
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
    const card = this.cards.shown(query.cardId);
    const to = rejectsTo(card, canChangeFiles);
    const waits = reviewOf(card, this.cards.history(card.id), to, canChangeFiles);
    const review = waits && (await this.chain.madeNoChanges(card)) ? withNoChanges(card, waits) : waits;
    const detail = toDetailView(card, this.log.listForCard(card.id), {
      costUsd: cardSpendUsd(this.log.resultsForCard(card.id)),
      costLimitUsd: this.chain.costLimitUsd(card),
      canChangeFiles,
      ...(review ? { review } : {}),
      ...(to === undefined ? {} : { rejectsTo: to }),
      ...(card.work.kind === 'general' ? { folder: this.folders.pathFor(card.id) } : {}),
    });
    const cards = new Map(this.cards.all().map((c) => [c.id, c]));
    return {
      ...detail,
      ...preventionOf(card, this.cards.analyses(), cards),
      ...ticketsOf(card, cards, this.cards.startsAtOnce(card, 'finding')),
    };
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
      const card = this.cards.shown(id);
      return cardTrace(card, this.store.history(id), this.log.listForCard(id));
    });
  }
}
