import { Injectable } from '@nestjs/common';
import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { BackupFile, BackupPicks, FolderStatus, RestoreItemView, RestorePreviewView } from '@agent-board/events';
import { readBackupFile, type BackupSecrets } from '../domain/backup-file.js';
import { backupFile, boardBackedUp, checkBackupPicks, folderCandidates, type BoardSettings } from '../domain/backup.js';
import { restoreItems } from '../domain/restore-items.js';
import { BoardSecrets, BoardSettingsReader } from './backup-reading.js';
import { CardAccess } from './card-access.js';
import { RepoCheck, TriggerLog } from './ports.js';

/** The user downloads a backup of the parts picked; secrets go in locked with the passphrase. */
export class MakeBackupCommand {
  constructor(
    readonly picks: BackupPicks,
    readonly passphrase?: string,
  ) {}
}

@CommandHandler(MakeBackupCommand)
export class MakeBackupHandler implements ICommandHandler<MakeBackupCommand, BackupFile> {
  constructor(
    private readonly reader: BoardSettingsReader,
    private readonly secrets: BoardSecrets,
    private readonly cards: CardAccess,
    private readonly log: TriggerLog,
  ) {}

  /** Records only what was picked: the file itself is never kept. */
  async execute({ picks, passphrase = '' }: MakeBackupCommand): Promise<BackupFile> {
    checkBackupPicks(picks, passphrase);
    const board = await this.reader.settings();
    const sealed = picks.secrets ? await this.secrets.seal(passphrase) : undefined;
    const ctx = this.cards.context();
    const file = backupFile(board, picks, ctx.at, sealed);
    this.log.append(boardBackedUp(picks, ctx));
    return file;
  }
}

/** A backup file read and compared with this board. */
export interface OpenedBackup {
  readonly file: BackupFile;
  readonly here: BoardSettings;
  /** The backup's secrets, when it holds some and the passphrase opened them. */
  readonly secrets?: BackupSecrets;
  readonly items: RestoreItemView[];
}

/** Reads a backup file the user picked, opens its secrets with the passphrase, and compares it with this board. */
@Injectable()
export class BackupOpener {
  constructor(
    private readonly reader: BoardSettingsReader,
    private readonly secrets: BoardSecrets,
    private readonly repos: RepoCheck,
  ) {}

  async open(json: unknown, passphrase: string | undefined): Promise<OpenedBackup> {
    const file = readBackupFile(json);
    const here = await this.reader.settings();
    const locked = file.secrets === undefined || passphrase === undefined || passphrase === '';
    const secrets =
      locked || file.secrets === undefined ? undefined : await this.secrets.open(file.secrets, passphrase);
    const compare = secrets && { backup: secrets, here: await this.secrets.read() };
    const items = restoreItems(file, here, compare, await this.folders(file, here));
    return { file, here, ...(secrets && { secrets }), items };
  }

  /**
   * Where each project only the backup has is on this Mac: the first git repo among its old path and a folder of the
   * same name beside this board's own projects.
   */
  private async folders(
    file: BackupFile,
    here: BoardSettings,
  ): Promise<Map<string, { status: FolderStatus; path: string }>> {
    const found = new Map<string, { status: FolderStatus; path: string }>();
    const mine = here.projects.map((p) => p.folder);
    for (const project of file.projects ?? []) {
      for (const path of folderCandidates(project.folder, mine)) {
        if ((await this.repos.problem(path)) !== undefined) continue;
        found.set(project.folder, { status: path === project.folder ? 'found' : 'moved', path });
        break;
      }
    }
    return found;
  }
}

/** What restoring the backup would do, item by item. */
export class PreviewRestoreQuery {
  constructor(
    readonly file: unknown,
    readonly passphrase?: string,
  ) {}
}

@QueryHandler(PreviewRestoreQuery)
export class PreviewRestoreHandler implements IQueryHandler<PreviewRestoreQuery, RestorePreviewView> {
  constructor(private readonly opener: BackupOpener) {}

  async execute({ file, passphrase }: PreviewRestoreQuery): Promise<RestorePreviewView> {
    const opened = await this.opener.open(file, passphrase);
    const secrets = opened.file.secrets === undefined ? 'none' : opened.secrets ? 'open' : 'locked';
    return { madeAt: opened.file.madeAt, secrets, items: opened.items };
  }
}
