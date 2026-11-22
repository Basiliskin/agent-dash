import { BadRequestException, Controller, Get, Query, UseFilters } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { StatsDays, StatsView } from '@agent-board/events';
import { GetStatsQuery } from '../../application/stats-queries.js';
import { BoardErrorFilter } from './board-error.filter.js';

/** The Stats page: each project's numbers over the last 7, 30 or 90 days. */
@Controller('stats')
@UseFilters(BoardErrorFilter)
export class StatsController {
  constructor(private readonly queries: QueryBus) {}

  /** `?days=7`, `30` or `90`; 30 when left out. */
  @Get()
  stats(@Query('days') days: unknown): Promise<StatsView> {
    return this.queries.execute(new GetStatsQuery(statsDays(days)));
  }
}

/** The period asked for, in days: 30 unless it names 7, 30 or 90. */
function statsDays(value: unknown): StatsDays {
  if (value === undefined || value === '') return 30;
  const days = Number(value);
  if (days === 7 || days === 30 || days === 90) return days;
  throw new BadRequestException('Stats cover 7, 30 or 90 days');
}
