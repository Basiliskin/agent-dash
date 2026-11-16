import { Body, Controller, Post, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { AgentView } from '@agent-board/events';
import { GetAgentsQuery } from '../../application/board-queries.js';
import { CreateAgentCommand } from '../../application/create-agent.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseNewAgentBody } from './request-bodies.js';

/** The Agents page makes a new agent from a skill folder; the answer is every agent as it now stands. */
@Controller('agents')
@UseFilters(BoardErrorFilter)
export class AgentsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Post()
  async create(@Body() body: unknown): Promise<AgentView[]> {
    await this.commands.execute(new CreateAgentCommand(parseNewAgentBody(body)));
    return this.queries.execute(new GetAgentsQuery());
  }
}
