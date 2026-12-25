import { Controller, Get, HttpCode, Param, Post, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Briefing, RoutineView } from '@agent-board/events';
import {
  ReadAllBriefingsCommand,
  ReadBriefingCommand,
  RunRoutineCommand,
} from '../../application/routines/briefing-commands.js';
import { GetBriefingQuery, GetRoutinesQuery } from '../../application/routines/routine-queries.js';
import { BoardErrorFilter } from './board-error.filter.js';

/** Routines and their briefings, for the Routines page. */
@Controller('routines')
@UseFilters(BoardErrorFilter)
export class RoutinesController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get()
  list(): Promise<RoutineView[]> {
    return this.queries.execute(new GetRoutinesQuery());
  }

  /** Run now: starts a briefing and answers at once with every routine; refused while one is being made. */
  @Post(':name/run')
  @HttpCode(202)
  async run(@Param('name') name: string): Promise<RoutineView[]> {
    await this.commands.execute(new RunRoutineCommand(name));
    return this.queries.execute(new GetRoutinesQuery());
  }
}

/** One briefing in full, and marking briefings Read. */
@Controller('briefings')
@UseFilters(BoardErrorFilter)
export class BriefingsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  /** Mark all read; answers with every routine. */
  @Post('read')
  @HttpCode(200)
  async readAll(): Promise<RoutineView[]> {
    await this.commands.execute(new ReadAllBriefingsCommand());
    return this.queries.execute(new GetRoutinesQuery());
  }

  /** Reading a briefing here does not mark it Read; the page says so when the user opens it. */
  @Get(':id')
  briefing(@Param('id') id: string): Promise<Briefing> {
    return this.queries.execute(new GetBriefingQuery(id));
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@Param('id') id: string): Promise<Briefing> {
    return this.commands.execute(new ReadBriefingCommand(id));
  }
}
