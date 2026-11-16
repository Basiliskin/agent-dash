import { Controller, Get, UseFilters } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { HelpArticleView, HelpStepView } from '@agent-board/events';
import { GetGettingStartedQuery, GetHelpQuery } from '../../application/help.js';
import { BoardErrorFilter } from './board-error.filter.js';

/** The Help page and each page's `?` drawer: the articles in `docs/help/`, and the Getting started checklist. */
@Controller('help')
@UseFilters(BoardErrorFilter)
export class HelpController {
  constructor(private readonly queries: QueryBus) {}

  @Get()
  articles(): Promise<HelpArticleView[]> {
    return this.queries.execute(new GetHelpQuery());
  }

  /** Runs `claude --version` and `gh auth status`, so it can take a few seconds. */
  @Get('getting-started')
  gettingStarted(): Promise<HelpStepView[]> {
    return this.queries.execute(new GetGettingStartedQuery());
  }
}
