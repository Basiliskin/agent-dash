import type { Provider } from '@nestjs/common';
import { homedir } from 'node:os';
import { BackupOpener, MakeBackupHandler, PreviewRestoreHandler } from './application/backup.js';
import { EnvFileStore, SecretBox } from './application/backup-ports.js';
import { BoardSecrets, BoardSettingsReader, TriggerFiles } from './application/backup-reading.js';
import { BackupRecord, RestoreBackupHandler, RestoreSteps } from './application/restore-backup.js';
import type { ServerConfig } from './infrastructure/config.js';
import { envFilePath, FileEnvStore } from './infrastructure/env-file.js';
import { ScryptSecretBox } from './infrastructure/scrypt-secret-box.js';
import { REMOTE_HOST } from './interface/http/backup.controller.js';

/**
 * Backups' wiring, for BoardModule: the lock for their secrets, the env file the board read at start, and the
 * commands. `config` is BoardModule's token.
 */
export function backupProviders(config: symbol): Provider[] {
  return [
    { provide: SecretBox, useClass: ScryptSecretBox },
    { provide: EnvFileStore, useFactory: () => new FileEnvStore(envFilePath(process.env, homedir())) },
    { provide: REMOTE_HOST, useFactory: (c: ServerConfig) => c.remoteHost ?? null, inject: [config] },
    TriggerFiles,
    BoardSettingsReader,
    BoardSecrets,
    BackupOpener,
    BackupRecord,
    RestoreSteps,
    MakeBackupHandler,
    PreviewRestoreHandler,
    RestoreBackupHandler,
  ];
}
