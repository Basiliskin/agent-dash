import { Body, Controller, Post, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { TemplateView } from '@agent-board/events';
import { GetTemplatesQuery } from '../../application/board-queries.js';
import { CreateTemplateCommand } from '../../application/create-template.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseNewTemplateBody } from './request-bodies.js';

/** The New card dialog saves a chain it composed as a template; the answer is every template as it now stands. */
@Controller('templates')
@UseFilters(BoardErrorFilter)
export class TemplatesController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Post()
  async create(@Body() body: unknown): Promise<TemplateView[]> {
    await this.commands.execute(new CreateTemplateCommand(parseNewTemplateBody(body)));
    return this.queries.execute(new GetTemplatesQuery());
  }
}
