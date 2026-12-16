import type { IncomingMessage } from 'node:http';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { BackupFile, BackupPicks, RestorePreviewView, RestoreResultView, RestoreTake } from '@agent-board/events';
import { MakeBackupCommand, PreviewRestoreQuery } from '../../application/backup.js';
import { RestoreBackupCommand } from '../../application/restore-backup.js';
import { needsLogin } from '../../domain/login.js';
import { BoardErrorFilter } from './board-error.filter.js';

/** The host other devices reach the board by, or `null` when remote access is off. */
export const REMOTE_HOST = Symbol('REMOTE_HOST');

/** Why secrets are refused to a request from another device. */
export const SECRETS_HERE_ONLY = 'Secrets go into a backup or come out of one only on the Mac the board runs on.';

const PICKS = ['settings', 'projects', 'schedules', 'webhooks', 'secrets'] as const;

/**
 * Backups on the Settings page: download one of the parts picked, see what restoring one would do, and restore the
 * items taken. Secrets travel only for a request made on this Mac, never from a phone through remote access.
 */
@Controller()
@UseFilters(BoardErrorFilter)
export class BackupController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
    @Inject(REMOTE_HOST) private readonly remoteHost: string | null,
  ) {}

  @Post('backup')
  @HttpCode(200)
  backup(@Req() request: IncomingMessage, @Body() body: unknown): Promise<BackupFile> {
    const value = asObject(body);
    const picks = asObject(value['picks'], 'picks');
    const flags = Object.fromEntries(PICKS.map((key) => [key, picks[key] === true])) as unknown as BackupPicks;
    if (flags.secrets) this.onThisMac(request);
    return this.commands.execute(new MakeBackupCommand(flags, passphraseOf(value)));
  }

  @Post('restore/preview')
  @HttpCode(200)
  preview(@Req() request: IncomingMessage, @Body() body: unknown): Promise<RestorePreviewView> {
    const value = asObject(body);
    const passphrase = passphraseOf(value);
    if (passphrase !== undefined) this.onThisMac(request);
    return this.queries.execute(new PreviewRestoreQuery(value['file'], passphrase));
  }

  @Post('restore')
  @HttpCode(200)
  restore(@Req() request: IncomingMessage, @Body() body: unknown): Promise<RestoreResultView> {
    const value = asObject(body);
    const passphrase = passphraseOf(value);
    if (passphrase !== undefined) this.onThisMac(request);
    return this.commands.execute(new RestoreBackupCommand(value['file'], passphrase, takesOf(value['take'])));
  }

  /** Refuses a request from another device, which remote access lets in with the board's password. */
  private onThisMac(request: IncomingMessage): void {
    const origin = {
      remoteHost: this.remoteHost ?? undefined,
      host: request.headers.host,
      forwardedHost: request.headersDistinct['x-forwarded-host']?.join(','),
      forwardedFor: request.headersDistinct['x-forwarded-for']?.join(','),
    };
    if (needsLogin(origin)) throw new ForbiddenException(SECRETS_HERE_ONLY);
  }
}

function asObject(body: unknown, at = 'The body'): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException(`${at} must be a JSON object`);
  }
  return body as Record<string, unknown>;
}

/** The passphrase when one was given; an empty one counts as none. */
function passphraseOf(value: Record<string, unknown>): string | undefined {
  const passphrase = value['passphrase'];
  if (passphrase === undefined || passphrase === '') return undefined;
  if (typeof passphrase !== 'string') throw new BadRequestException('passphrase must be text');
  return passphrase;
}

/** The items taken: each a `key`, and for a new project the `folder` it is in on this Mac. */
function takesOf(take: unknown): RestoreTake[] {
  if (!Array.isArray(take)) throw new BadRequestException('take must be a list of the items to restore');
  return take.map((item: unknown) => {
    const value = asObject(item, 'Each item taken');
    const { key, folder } = value;
    if (typeof key !== 'string') throw new BadRequestException('Each item taken needs its key');
    if (folder !== undefined && typeof folder !== 'string') throw new BadRequestException('folder must be text');
    return { key, ...(folder === undefined ? {} : { folder }) };
  });
}
