import { Controller, Get, HttpCode, Param, Post, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { LessonView } from '@agent-board/events';
import { GetLessonsQuery } from '../../application/lesson-queries.js';
import { AcceptLessonCommand, DiscardLessonCommand, RedraftLessonCommand } from '../../application/review-lesson.js';
import { BoardErrorFilter } from './board-error.filter.js';

/** Lessons asked for when rejecting cards, and the user's decisions on them. */
@Controller('lessons')
@UseFilters(BoardErrorFilter)
export class LessonsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  /** Every lesson, oldest first. */
  @Get()
  list(): Promise<LessonView[]> {
    return this.queries.execute(new GetLessonsQuery());
  }

  /** Writes the proposed role.md; refused when the file changed since the draft. */
  @Post(':id/accept')
  @HttpCode(200)
  accept(@Param('id') id: string): Promise<LessonView> {
    return this.commands.execute(new AcceptLessonCommand(id));
  }

  /** Sets the lesson aside; the agent is untouched. */
  @Post(':id/discard')
  @HttpCode(200)
  discard(@Param('id') id: string): Promise<LessonView> {
    return this.commands.execute(new DiscardLessonCommand(id));
  }

  /** Drafts the lesson again against the agent's current role.md. */
  @Post(':id/redraft')
  @HttpCode(200)
  redraft(@Param('id') id: string): Promise<LessonView> {
    return this.commands.execute(new RedraftLessonCommand(id));
  }
}
