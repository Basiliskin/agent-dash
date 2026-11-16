import { Body, Controller, Get, Param, Put, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { LimitsView } from '@agent-board/events';
import { GetLimitsQuery, SaveAgentLimitsCommand, SaveDefaultLimitsCommand } from '../../application/limit-commands.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseLimitsBody } from './request-bodies.js';

/**
 * The Settings page's limits: the defaults and each agent's own turns, time and task cost. Each save replaces every
 * limit of its scope, and answers with the whole page.
 */
@Controller('limits')
@UseFilters(BoardErrorFilter)
export class LimitsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get()
  limits(): Promise<LimitsView> {
    return this.queries.execute(new GetLimitsQuery());
  }

  @Put()
  saveDefaults(@Body() body: unknown): Promise<LimitsView> {
    return this.commands.execute(new SaveDefaultLimitsCommand(parseLimitsBody(body)));
  }

  @Put('agents/:name')
  saveAgent(@Param('name') name: string, @Body() body: unknown): Promise<LimitsView> {
    return this.commands.execute(new SaveAgentLimitsCommand(name, parseLimitsBody(body)));
  }
}
