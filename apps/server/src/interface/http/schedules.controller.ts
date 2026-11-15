import { Body, Controller, Delete, Param, Post, Put, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { ScheduleView } from '@agent-board/events';
import { GetSchedulesQuery } from '../../application/schedule-queries.js';
import { DeleteTriggerCommand, SaveScheduleCommand } from '../../application/trigger-commands.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseScheduleBody, parseTriggerName } from './request-bodies.js';

/** The Schedules page makes, changes and deletes schedule files; each answer is every schedule as it now stands. */
@Controller('schedules')
@UseFilters(BoardErrorFilter)
export class SchedulesController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Post()
  async create(@Body() body: unknown): Promise<ScheduleView[]> {
    await this.commands.execute(new SaveScheduleCommand(parseTriggerName(body), parseScheduleBody(body), true));
    return this.queries.execute(new GetSchedulesQuery());
  }

  @Put(':name')
  async edit(@Param('name') name: string, @Body() body: unknown): Promise<ScheduleView[]> {
    await this.commands.execute(new SaveScheduleCommand(name, parseScheduleBody(body), false));
    return this.queries.execute(new GetSchedulesQuery());
  }

  @Delete(':name')
  async remove(@Param('name') name: string): Promise<ScheduleView[]> {
    await this.commands.execute(new DeleteTriggerCommand('schedule', name));
    return this.queries.execute(new GetSchedulesQuery());
  }
}
