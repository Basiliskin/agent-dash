import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Sse,
  StreamableFile,
  UseFilters,
  type MessageEvent,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Observable } from 'rxjs';
import type {
  Attachment,
  BranchUpdateView,
  CardDetailView,
  CardSummaryView,
  CardWork,
  PullRequestView,
  TraceEntryView,
  WorkFileContentView,
  WorkFileView,
} from '@agent-board/events';
import { AnswerQuestionsCommand } from '../../application/answer-questions.js';
import { ReadAttachmentQuery } from '../../application/attachments.js';
import { ReadTaskFileQuery, type TaskFile } from '../../application/task-files.js';
import { ListCardFilesQuery, ReadCardFileQuery } from '../../application/card-files.js';
import { ArchiveCardCommand, DeleteCardCommand, RestoreCardCommand } from '../../application/archive-card.js';
import { DiscardCardCommand } from '../../application/discard-card.js';
import { GetArchiveQuery, GetBoardQuery, GetCardQuery, GetCardTraceQuery } from '../../application/card-queries.js';
import { KillTaskCommand, PauseTaskCommand, ResumeTaskCommand } from '../../application/control-task.js';
import { CreateCardCommand } from '../../application/create-card.js';
import { EditCardCommand } from '../../application/edit-card.js';
import { MoveCardToReadyCommand } from '../../application/move-card-to-ready.js';
import { MergePullRequestCommand } from '../../application/merge-pull-request.js';
import { GetPullRequestQuery, UpdatePullRequestCommand } from '../../application/update-pull-request.js';
import { RaiseCostLimitCommand } from '../../application/raise-cost-limit.js';
import {
  ApproveCardCommand,
  AskAgentToFixCommand,
  RejectCardCommand,
  StopAtCheckpointCommand,
} from '../../application/review-card.js';
import { LiveFeed } from '../../application/ports.js';
import { parseAttachments } from './attachment-body.js';
import { BoardErrorFilter } from './board-error.filter.js';
import {
  parseAnswersBody,
  parseCostLimitBody,
  parseCreateCardBody,
  parseEditCardBody,
  parseNoteBody,
  parseWithoutChanges,
  parseRejectCardBody,
  requiredQuery,
} from './request-bodies.js';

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
    // A picked project replaces the repo path; without one, repo work goes to the start repo's project.
    const { repoPath, work, ...rest } = parseCreateCardBody(body);
    const cardWork: CardWork =
      work === 'general' ? { kind: 'general' } : { kind: 'repo', repoPath: repoPath ?? this.defaultRepoPath };
    return this.commands.execute(new CreateCardCommand({ ...rest, work: cardWork }, parseAttachments(body)));
  }

  /** The Archive page: archived Done cards, the most recently archived first. */
  @Get('archived')
  archived(): Promise<CardSummaryView[]> {
    return this.queries.execute(new GetArchiveQuery());
  }

  @Get(':id')
  card(@Param('id') id: string): Promise<CardDetailView> {
    return this.queries.execute(new GetCardQuery(id));
  }

  @Get(':id/trace')
  trace(@Param('id') id: string): Promise<TraceEntryView[]> {
    return this.queries.execute(new GetCardTraceQuery(id));
  }

  /** The files in a general-work card's folder. */
  @Get(':id/files')
  files(@Param('id') id: string): Promise<WorkFileView[]> {
    return this.queries.execute(new ListCardFilesQuery(id));
  }

  /** One file of a general-work card's folder: `?path=REPORT.md`. */
  @Get(':id/file')
  file(@Param('id') id: string, @Query('path') path: unknown): Promise<WorkFileContentView> {
    return this.queries.execute(new ReadCardFileQuery(id, requiredQuery(path, 'path')));
  }

  /** One of the card's attachments, by its number: a picture shows in the page, any other file downloads. */
  @Get(':id/attachments/:number')
  // An SVG or HTML file opened on its own must not run scripts with the server's origin.
  @Header('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'")
  @Header('X-Content-Type-Options', 'nosniff')
  async attachment(@Param('id') id: string, @Param('number') number: string): Promise<StreamableFile> {
    const { attachment, bytes } = await this.queries.execute<
      ReadAttachmentQuery,
      { attachment: Attachment; bytes: Uint8Array }
    >(new ReadAttachmentQuery(id, Number(number)));
    const disposition = attachment.mediaType.startsWith('image/') ? 'inline' : 'attachment';
    return new StreamableFile(bytes, {
      type: attachment.mediaType,
      disposition: `${disposition}; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
      length: bytes.byteLength,
    });
  }

  /**
   * A file of a task's branch, such as the HTML prototype it built and the styles it links, for the board to open in a
   * tab. The page runs sandboxed in an origin of its own, so its scripts cannot call the server as the user.
   */
  @Get(':id/tasks/:taskId/files/*path')
  @Header('Content-Security-Policy', 'sandbox allow-scripts allow-popups')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-cache')
  async taskFile(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @Param('path') path: string | string[],
  ): Promise<StreamableFile> {
    const file = await this.queries.execute<ReadTaskFileQuery, TaskFile>(
      new ReadTaskFileQuery(id, taskId, Array.isArray(path) ? path.join('/') : path),
    );
    return new StreamableFile(file.bytes, { type: file.mediaType, length: file.bytes.byteLength });
  }

  @Post(':id/ready')
  @HttpCode(200)
  ready(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new MoveCardToReadyCommand(id));
  }

  /**
   * Pushes the card's branch and opens a draft pull request, when its repo is on GitHub. At a checkpoint, the body's
   * note says what the user decided, with any files in its `attachments`, and the chain goes on. A repo card whose
   * agents committed nothing is refused with 409, unless the body says `withoutChanges`: then it is Done as it is.
   */
  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    return this.commands.execute(
      new ApproveCardCommand(id, parseNoteBody(body), parseAttachments(body), parseWithoutChanges(body)),
    );
  }

  /** Moves a Done card from the Board to the Archive page. */
  @Post(':id/archive')
  @HttpCode(200)
  archive(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new ArchiveCardCommand(id));
  }

  /** Brings an archived card back to the Board. */
  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new RestoreCardCommand(id));
  }

  /**
   * Saves a card's Edit form. A Backlog or Ready card's title and goal change before it starts, with any files added
   * to the goal in the body's `attachments`; an issue card follows its issue instead. The body's `tasks`, the whole
   * chain, changes the tasks that have not started, on any card not Done that has some.
   */
  @Put(':id')
  edit(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    return this.commands.execute(new EditCardCommand(id, parseEditCardBody(body), parseAttachments(body)));
  }

  /**
   * Deletes a Done or Backlog card for good: it shows nowhere after this. Its events, attachments, folder, branches
   * and pull request stay. A card in Ready, Running or Needs review is refused.
   */
  @Delete(':id')
  delete(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new DeleteCardCommand(id));
  }

  /** Squash-merges a Done card's pull request into the default branch; 409 with GitHub's reason when it refuses. */
  @Post(':id/merge')
  @HttpCode(200)
  merge(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new MergePullRequestCommand(id));
  }

  /** A Done card's pull request as GitHub sees it now: whether it can merge, and into which branch. */
  @Get(':id/pull-request')
  pullRequest(@Param('id') id: string): Promise<PullRequestView> {
    return this.queries.execute(new GetPullRequestQuery(id));
  }

  /**
   * Merges the base into a Done card's pull request: pushed when clean, or, on conflicts, the card goes back to
   * Running with a task that resolves them.
   */
  @Post(':id/update-branch')
  @HttpCode(200)
  updateBranch(@Param('id') id: string): Promise<BranchUpdateView> {
    return this.commands.execute(new UpdatePullRequestCommand(id));
  }

  /**
   * Stops the card at its checkpoint with the body's note and any files in its `attachments`: its work is kept and
   * the rest of the chain cancelled.
   */
  @Post(':id/stop')
  @HttpCode(200)
  stop(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    return this.commands.execute(new StopAtCheckpointCommand(id, parseNoteBody(body) ?? '', parseAttachments(body)));
  }

  /**
   * Discards a card whose task failed: the rest of its chain is cancelled, nothing is pushed, and it moves to Done.
   * Its branches stay.
   */
  @Post(':id/discard')
  @HttpCode(200)
  discard(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new DiscardCardCommand(id));
  }

  /** Sends the card back to its agent, in the same session, with the user's comment. */
  @Post(':id/reject')
  @HttpCode(200)
  reject(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    const { comment, lesson } = parseRejectCardBody(body);
    const attachments = parseAttachments(body);
    return this.commands.execute(new RejectCardCommand(id, comment, lesson, attachments));
  }

  /** Sends a failed task back to its agent to fix what it left out, with no comment to write. */
  @Post(':id/fix')
  @HttpCode(200)
  fix(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new AskAgentToFixCommand(id));
  }

  /** Answers the questions the card's agent asked; its session continues with them. */
  @Post(':id/answers')
  @HttpCode(200)
  answer(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    return this.commands.execute(new AnswerQuestionsCommand(id, parseAnswersBody(body), parseAttachments(body)));
  }

  /** Lets the card spend more: the body's `limitUsd` becomes its own cost limit, above the one it has. */
  @Post(':id/cost-limit')
  @HttpCode(200)
  raiseCostLimit(@Param('id') id: string, @Body() body: unknown): Promise<CardSummaryView> {
    return this.commands.execute(new RaiseCostLimitCommand(id, parseCostLimitBody(body)));
  }

  /** Stops the running task's session to continue it later; its slot goes to a waiting card meanwhile. */
  @Post(':id/pause')
  @HttpCode(200)
  pause(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new PauseTaskCommand(id));
  }

  /** Continues the paused task in its own session, as soon as a slot is free. */
  @Post(':id/resume')
  @HttpCode(200)
  resume(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new ResumeTaskCommand(id));
  }

  /** Stops the running or paused task for good; the card goes to Needs review. */
  @Post(':id/kill')
  @HttpCode(200)
  kill(@Param('id') id: string): Promise<CardSummaryView> {
    return this.commands.execute(new KillTaskCommand(id));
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
