import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Briefing, RoutineTrialView, RoutineView, RoutineWriterReply } from '@agent-board/events';
import {
  ReadAllBriefingsCommand,
  ReadBriefingCommand,
  RunRoutineCommand,
} from '../../application/routines/briefing-commands.js';
import { GetBriefingQuery, GetRoutinesQuery } from '../../application/routines/routine-queries.js';
import {
  AskRoutineWriterCommand,
  DeleteRoutineCommand,
  SaveRoutineCommand,
  TryRoutineCommand,
} from '../../application/routines/routine-writer-commands.js';
import { GetRoutineTrialQuery } from '../../application/routines/routine-trials.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseNewRoutineBody, parseRoutineBody, parseRoutineWriterBody } from './routine-bodies.js';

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

  /** Writes a new routine's file; refused when the name is taken. */
  @Post()
  async create(@Body() body: unknown): Promise<RoutineView[]> {
    const { name, fields } = parseNewRoutineBody(body);
    await this.commands.execute(new SaveRoutineCommand(name, fields, true));
    return this.queries.execute(new GetRoutinesQuery());
  }

  /** The routine writer's next message. Nothing of the talk is kept here: each call sends all of it. */
  @Post('writer')
  @HttpCode(200)
  ask(@Body() body: unknown): Promise<RoutineWriterReply> {
    const { messages, draft } = parseRoutineWriterBody(body);
    return this.commands.execute(new AskRoutineWriterCommand(messages, draft));
  }

  /** Starts a trial briefing from a draft; the page asks for it by its id until it is made. */
  @Post('trials')
  @HttpCode(202)
  startTrial(@Body() body: unknown): Promise<RoutineTrialView> {
    const { name, fields } = parseNewRoutineBody(body);
    return this.commands.execute(new TryRoutineCommand(name, fields));
  }

  @Get('trials/:id')
  trial(@Param('id') id: string): Promise<RoutineTrialView> {
    return this.queries.execute(new GetRoutineTrialQuery(id));
  }

  @Put(':name')
  async edit(@Param('name') name: string, @Body() body: unknown): Promise<RoutineView[]> {
    await this.commands.execute(new SaveRoutineCommand(name, parseRoutineBody(body), false));
    return this.queries.execute(new GetRoutinesQuery());
  }

  /** Deletes the file; its briefings stay. */
  @Delete(':name')
  async remove(@Param('name') name: string): Promise<RoutineView[]> {
    await this.commands.execute(new DeleteRoutineCommand(name));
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
