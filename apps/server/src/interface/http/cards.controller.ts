import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Sse,
  UseFilters,
  type MessageEvent,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Observable } from 'rxjs';
import type { CardDetailView, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { GetBoardQuery, GetCardQuery, GetCardTraceQuery } from '../../application/card-queries.js';
import { CreateCardCommand } from '../../application/create-card.js';
import { MoveCardToReadyCommand } from '../../application/move-card-to-ready.js';
import { ApproveCardCommand, RejectCardCommand } from '../../application/review-card.js';
import { LiveFeed } from '../../application/ports.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseCreateCardBody, parseRejectCardBody } from './request-bodies.js';

/** The repo a card works on when the request names none. */
export const DEFAULT_REPO_PATH = Symbol('DEFAULT_REPO_PATH');

@Controller('cards')
@UseFilters(BoardErrorFilter)
export class CardsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
    private readonly feed: LiveFeed,
    @Inject(DEFAULT_REPO_PATH) private readonly defaultRepoPath: string,
  ) {}

  @Get()
  board(): Promise<CardSummaryView[]> {
    return this.queries.execute(new GetBoardQuery());
  }

  @Post()
  create(@Body() body: unknown): Promise<CardSummaryView> {
    const { repoPath, ...rest } = parseCreateCardBody(body);
    return this.commands.execute(new CreateCardCommand({ ...rest, repoPath: repoPath ?? this.defaultRepoPath }));
  }

  @Get(':id')
  card(@Param('id') id: string): Promise<CardDetailView> {
    return this.queries.execute(new GetCardQuery(id));
  }

  @Get(':id/trace')
  trace(@Param('id') id: string): Promise<TraceEntryView[]> {
    return this.queries.execute(new GetCardTraceQuery(id));
  }

  @Post(':id/ready')
  @HttpCode(200)
  ready(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new MoveCardToReadyCommand(id));
  }

  /** Pushes the card's branch and opens a draft pull request, when its repo is on GitHub. */
  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new ApproveCardCommand(id));
  }

  /** Sends the card back to its agent, in the same session, with the user's comment. */
  @Post(':id/reject')
  @HttpCode(200)
  reject(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    return this.commands.execute(new RejectCardCommand(id, parseRejectCardBody(body).comment));
  }

  /** Live items for one card while the viewer stays connected. History comes from `GET /cards/:id`. */
  @Sse(':id/live')
  live(@Param('id') id: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) =>
      this.feed.subscribe(id, (item) => {
        subscriber.next({ data: item });
      }),
    );
  }
}
