import { Controller, Get } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AgentView, CapacityView, FleetView, LessonView, TemplateView } from '@agent-board/events';
import { GetAgentsQuery, GetCapacityQuery, GetFleetQuery, GetTemplatesQuery } from '../../application/board-queries.js';
import { GetLessonsQuery } from '../../application/lesson-queries.js';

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

  /** Every running and paused task: run time, turns, cost, how long it has been quiet, and whether it looks stuck. */
  @Get('fleet')
  fleet(): Promise<FleetView> {
    return this.queries.execute(new GetFleetQuery());
  }

  /** Every lesson asked for when rejecting a card, oldest first. */
  @Get('lessons')
  lessons(): Promise<LessonView[]> {
    return this.queries.execute(new GetLessonsQuery());
  }

  @Get('capacity')
  capacity(): Promise<CapacityView> {
    return this.queries.execute(new GetCapacityQuery());
  }
}
