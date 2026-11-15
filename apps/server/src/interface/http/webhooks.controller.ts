import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
  UseFilters,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { WebhookView } from '@agent-board/events';
import {
  CallWebhookCommand,
  GetWebhooksQuery,
  UnknownWebhookError,
  WebhookRefusedError,
  type WebhookOutcome,
} from '../../application/webhook-calls.js';
import {
  DeleteTriggerCommand,
  MakeWebhookSecretCommand,
  SaveWebhookCommand,
} from '../../application/trigger-commands.js';
import { BoardErrorFilter } from './board-error.filter.js';
import { parseTriggerBody, parseTriggerName } from './request-bodies.js';

/** The header a caller puts the webhook's secret in. */
export const SECRET_HEADER = 'x-agent-board-secret';

/** Addresses of the board's own machine; any other caller is refused before its secret is looked at. */
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

@Controller('webhooks')
@UseFilters(BoardErrorFilter)
export class WebhooksController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  /**
   * Every webhook file, with its newest card and anything stopping it. A secret the board keeps is shown, for the
   * page to give the ready-made call; the server answers only this machine. A secret in its environment never is.
   */
  @Get()
  list(): Promise<WebhookView[]> {
    return this.queries.execute(new GetWebhooksQuery());
  }

  /** The Schedules page makes a webhook, with a new secret the board keeps; the answer is every webhook. */
  @Post()
  async create(@Body() body: unknown): Promise<WebhookView[]> {
    await this.commands.execute(new SaveWebhookCommand(parseTriggerName(body), parseTriggerBody(body), true));
    return this.list();
  }

  @Put(':name')
  async edit(@Param('name') name: string, @Body() body: unknown): Promise<WebhookView[]> {
    await this.commands.execute(new SaveWebhookCommand(name, parseTriggerBody(body), false));
    return this.list();
  }

  @Delete(':name')
  async remove(@Param('name') name: string): Promise<WebhookView[]> {
    await this.commands.execute(new DeleteTriggerCommand('webhook', name));
    return this.list();
  }

  /** A new secret in place of the old one, which stops working at once. */
  @Post(':name/secret')
  @HttpCode(200)
  async renewSecret(@Param('name') name: string): Promise<WebhookView[]> {
    await this.commands.execute(new MakeWebhookSecretCommand(name));
    return this.list();
  }

  /** A local program asks for the webhook's card: `{ "text": "..." }` is optional and is added to the goal. */
  @Post(':name')
  @HttpCode(202)
  async call(
    @Param('name') name: string,
    @Headers(SECRET_HEADER) secret: string | undefined,
    @Body() body: unknown,
    @Req() request: { socket: { remoteAddress?: string } },
  ): Promise<WebhookOutcome> {
    if (!LOCAL.has(request.socket.remoteAddress ?? ''))
      throw new ForbiddenException('Webhooks take calls only from this machine');
    try {
      return await this.commands.execute(new CallWebhookCommand(name, secret ?? '', textOf(body)));
    } catch (error) {
      throw httpError(error);
    }
  }
}

function textOf(body: unknown): string {
  if (body === undefined || body === null || (typeof body === 'object' && !('text' in body))) return '';
  const text = (body as { text?: unknown }).text;
  if (typeof text !== 'string') throw new BadRequestException('"text" must be text');
  return text;
}

function httpError(error: unknown): unknown {
  if (error instanceof UnknownWebhookError) return new NotFoundException(error.message);
  if (error instanceof WebhookRefusedError) {
    return error.reason === 'secret'
      ? new UnauthorizedException(error.message)
      : new UnprocessableEntityException(error.message);
  }
  return error;
}
