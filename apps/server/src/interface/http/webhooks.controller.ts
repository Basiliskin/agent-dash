import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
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

/** The header a caller puts the webhook's secret in. */
export const SECRET_HEADER = 'x-agent-board-secret';

/** Addresses of the board's own machine; any other caller is refused before its secret is looked at. */
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  /** Every webhook file, with its newest card and anything stopping it. Secrets are never shown. */
  @Get()
  list(): Promise<WebhookView[]> {
    return this.queries.execute(new GetWebhooksQuery());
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
