import { Controller, Get } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AgentView, CapacityView, TemplateView } from '@agent-board/events';
import { GetAgentsQuery, GetCapacityQuery, GetTemplatesQuery } from '../../application/board-queries.js';

/** What the board shows besides cards: the agents and templates a card can get, and how many cards may run. */
@Controller()
export class BoardController {
  constructor(private readonly queries: QueryBus) {}

  @Get('agents')
  agents(): Promise<AgentView[]> {
    return this.queries.execute(new GetAgentsQuery());
  }

  @Get('templates')
  templates(): Promise<TemplateView[]> {
    return this.queries.execute(new GetTemplatesQuery());
  }

  @Get('capacity')
  capacity(): Promise<CapacityView> {
    return this.queries.execute(new GetCapacityQuery());
  }
}
