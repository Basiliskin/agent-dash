import { Controller, Get } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type {
  AgentView,
  CapacityView,
  FleetView,
  IssueSyncView,
  ScheduleView,
  ServiceView,
  TemplateView,
  ToolchainView,
  ToolServerView,
} from '@agent-board/events';
import { GetAgentsQuery, GetCapacityQuery, GetFleetQuery, GetTemplatesQuery } from '../../application/board-queries.js';
import { GetIssueSyncQuery } from '../../application/issue-queries.js';
import { GetServicesQuery, GetToolchainsQuery, GetToolServersQuery } from '../../application/project-commands.js';
import { GetSchedulesQuery } from '../../application/schedule-queries.js';

/** What the board shows besides cards: the agents and templates a card can get, and how many cards may run. */
@Controller()
export class BoardController {
  constructor(private readonly queries: QueryBus) {}

  @Get('agents')
  agents(): Promise<AgentView[]> {
    return this.queries.execute(new GetAgentsQuery());
  }

  /** Every file in `tools/`: whether it is per-project or always on, and why it cannot be used. */
  @Get('tool-servers')
  toolServers(): Promise<ToolServerView[]> {
    return this.queries.execute(new GetToolServersQuery());
  }

  /** Every file in `toolchains/`, and why it cannot be used. */
  @Get('toolchains')
  toolchains(): Promise<ToolchainView[]> {
    return this.queries.execute(new GetToolchainsQuery());
  }

  /** Every file in `services/`, and why it cannot be used; never its admin login. */
  @Get('services')
  services(): Promise<ServiceView[]> {
    return this.queries.execute(new GetServicesQuery());
  }

  @Get('templates')
  templates(): Promise<TemplateView[]> {
    return this.queries.execute(new GetTemplatesQuery());
  }

  /** Every schedule file, with its next run and anything stopping it. */
  @Get('schedules')
  schedules(): Promise<ScheduleView[]> {
    return this.queries.execute(new GetSchedulesQuery());
  }

  /** How the GitHub Issues sync stands for each project on GitHub, and the issues it made no card from. */
  @Get('issues')
  issues(): Promise<IssueSyncView[]> {
    return this.queries.execute(new GetIssueSyncQuery());
  }

  /** Every running and paused task: run time, turns, cost, how long it has been quiet, and whether it looks stuck. */
  @Get('fleet')
  fleet(): Promise<FleetView> {
    return this.queries.execute(new GetFleetQuery());
  }

  @Get('capacity')
  capacity(): Promise<CapacityView> {
    return this.queries.execute(new GetCapacityQuery());
  }
}
