import { Body, Controller, Get, Param, Post, Put, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { AutoBoardView } from '@agent-board/events';
import {
  GetAutoQuery,
  SaveAutoSettingCommand,
  SendAutoReplyNowCommand,
  SetCardAutoCommand,
  SetCardAutoMergeCommand,
  UndoAutoReplyCommand,
} from '../../application/auto/auto-commands.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseAutoSettingBody, parseCardAutoBody } from './request-bodies.js';

/**
 * Auto: the switch in Settings, each card's own switch and Auto merge switch, and Undo or Send now on the reply Auto is about to send. Each
 * answers with the switch in Settings and what Auto does with every card.
 */
@Controller()
@UseFilters(BoardErrorFilter)
export class AutoController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get('auto')
  auto(): Promise<AutoBoardView> {
    return this.queries.execute(new GetAutoQuery());
  }

  @Put('auto')
  saveSetting(@Body() body: unknown): Promise<AutoBoardView> {
    return this.commands.execute(new SaveAutoSettingCommand(parseAutoSettingBody(body)));
  }

  @Put('cards/:id/auto')
  setCard(@Param('id') id: string, @Body() body: unknown): Promise<AutoBoardView> {
    return this.commands.execute(new SetCardAutoCommand(id, parseCardAutoBody(body)));
  }

  @Put('cards/:id/auto-merge')
  setCardMerge(@Param('id') id: string, @Body() body: unknown): Promise<AutoBoardView> {
    return this.commands.execute(new SetCardAutoMergeCommand(id, parseAutoSettingBody(body)));
  }

  @Post('cards/:id/auto/undo')
  undo(@Param('id') id: string): Promise<AutoBoardView> {
    return this.commands.execute(new UndoAutoReplyCommand(id));
  }

  @Post('cards/:id/auto/send')
  sendNow(@Param('id') id: string): Promise<AutoBoardView> {
    return this.commands.execute(new SendAutoReplyNowCommand(id));
  }
}
