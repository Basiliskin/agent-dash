import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { StatsDays, StatsView } from '@agent-board/events';
import { stats } from '../domain/stats.js';
import { CardStore, Clock, ProjectStore, SessionLog } from './ports.js';

/** The Stats page over the last 7, 30 or 90 days. */
export class GetStatsQuery {
  constructor(readonly days: StatsDays) {}
}

/** Every project's numbers over the period, read from every card's events and session results. */
@QueryHandler(GetStatsQuery)
export class GetStatsHandler implements IQueryHandler<GetStatsQuery, StatsView> {
  constructor(
    private readonly cards: CardStore,
    private readonly log: SessionLog,
    private readonly projects: ProjectStore,
    private readonly clock: Clock,
  ) {}

  execute({ days }: GetStatsQuery): Promise<StatsView> {
    const records = this.cards
      .list()
      .map((card) => ({ card, events: this.cards.history(card.id), results: this.log.resultsForCard(card.id) }));
    return Promise.resolve(stats(records, this.projects.list(), days, this.clock.now()));
  }
}
