// The backup's fakes, shared by its unit tests: a lock, an env file and a command bus. Not a test suite itself.
import type { CommandBus } from '@nestjs/cqrs';
import type { SealedSecrets } from '@agent-board/events';
import { InMemoryAutoSetting } from './auto/auto-fakes.test.js';
import { BackupOpener, MakeBackupHandler, PreviewRestoreHandler } from './backup.js';
import { EnvFileStore, SecretBox } from './backup-ports.js';
import { BoardSecrets, BoardSettingsReader, TriggerFiles } from './backup-reading.js';
import { FakeTriggerLog, FakeWebhooks, InMemoryLimitStore, fakeApp, type FakeApp } from './fakes.test.js';
import { CreateProjectCommand } from './project-commands.js';
import { BackupRecord, RestoreBackupHandler, RestoreSteps } from './restore-backup.js';

/** A lock anyone can read: the passphrase and the text, side by side. */
export class PlainBox extends SecretBox {
  seal(plain: string, passphrase: string): Promise<SealedSecrets> {
    return Promise.resolve({ kdf: 'scrypt', n: 2, r: 1, p: 1, salt: passphrase, iv: '', tag: '', data: plain });
  }
  open(sealed: SealedSecrets, passphrase: string): Promise<string | undefined> {
    return Promise.resolve(sealed.salt === passphrase ? sealed.data : undefined);
  }
}

export class InMemoryEnvFile extends EnvFileStore {
  values: Record<string, string> = {};
  read(): Promise<Record<string, string>> {
    return Promise.resolve({ ...this.values });
  }
  write(values: Readonly<Record<string, string>>): Promise<void> {
    this.values = { ...this.values, ...values };
    return Promise.resolve();
  }
}

/**
 * A command bus that records each command. It makes projects for real, so a restore can set their parts, and throws
 * for each command whose class is named in `refuse`.
 */
export class RecordingBus {
  readonly executed: object[] = [];
  readonly refuse = new Map<string, string>();
  constructor(private readonly make: (command: CreateProjectCommand) => Promise<unknown>) {}

  execute(command: object): Promise<unknown> {
    const why = this.refuse.get(command.constructor.name);
    if (why !== undefined) return Promise.reject(new Error(why));
    this.executed.push(command);
    return command instanceof CreateProjectCommand ? this.make(command) : Promise.resolve(undefined);
  }

  /** The class names of the commands executed, in order. */
  names(): string[] {
    return this.executed.map((c) => c.constructor.name);
  }
}

/** A board with backups wired to fakes. */
export interface BackupApp {
  readonly app: FakeApp;
  readonly auto: InMemoryAutoSetting;
  readonly limits: InMemoryLimitStore;
  readonly webhooks: FakeWebhooks;
  readonly envFile: InMemoryEnvFile;
  readonly log: FakeTriggerLog;
  readonly triggers: TriggerFiles;
  readonly reader: BoardSettingsReader;
  readonly secrets: BoardSecrets;
  readonly bus: RecordingBus;
  readonly backup: MakeBackupHandler;
  readonly preview: PreviewRestoreHandler;
  readonly restore: RestoreBackupHandler;
}

export function backupApp(): BackupApp {
  const app = fakeApp();
  const auto = new InMemoryAutoSetting();
  const limits = new InMemoryLimitStore();
  const webhooks = new FakeWebhooks();
  const envFile = new InMemoryEnvFile();
  const log = new FakeTriggerLog();
  const triggers = new TriggerFiles(app.schedules, webhooks);
  const reader = new BoardSettingsReader(auto, limits, app.projectStore, triggers);
  const secrets = new BoardSecrets(triggers, envFile, new PlainBox());
  const opener = new BackupOpener(reader, secrets, app.repos);
  const bus = new RecordingBus(async ({ fields }) => app.projects.view(await app.projects.create(fields)));
  const steps = new RestoreSteps(bus as unknown as CommandBus, app.projects, secrets);
  const record = new BackupRecord(app.cards, log);
  return {
    app,
    auto,
    limits,
    webhooks,
    envFile,
    log,
    triggers,
    reader,
    secrets,
    bus,
    backup: new MakeBackupHandler(reader, secrets, app.cards, log),
    preview: new PreviewRestoreHandler(opener),
    restore: new RestoreBackupHandler(opener, steps, triggers, record),
  };
}
