import { Injectable } from '@nestjs/common';
import type { BackupWebhook, ScheduleFields, SealedSecrets } from '@agent-board/events';
import { readSecrets, type BackupSecrets } from '../domain/backup-file.js';
import type { BoardSettings } from '../domain/backup.js';
import { DomainError } from '../domain/domain-error.js';
import { AutoSettingStore } from './auto/ports.js';
import { EnvFileStore, SecretBox } from './backup-ports.js';
import { specView } from './made-cards.js';
import { LimitStore, ProjectStore, ScheduleCatalog, WebhookCatalog } from './ports.js';

/** The schedule and webhook files that can be read, as a backup holds them. */
@Injectable()
export class TriggerFiles {
  constructor(
    private readonly schedules: ScheduleCatalog,
    private readonly webhooks: WebhookCatalog,
  ) {}

  async scheduleFields(): Promise<{ name: string; fields: ScheduleFields }[]> {
    return (await this.schedules.list()).flatMap((file) =>
      'schedule' in file
        ? [{ name: file.name, fields: { cron: file.schedule.cron, ...specView(file.schedule.card) } }]
        : [],
    );
  }

  async webhookFields(): Promise<BackupWebhook[]> {
    return (await this.webhooks.list()).flatMap((file) => {
      if (!('webhook' in file)) return [];
      const { secretEnv, card } = file.webhook;
      return [{ name: file.name, ...(secretEnv === undefined ? {} : { secretEnv }), fields: specView(card) }];
    });
  }

  /** The secrets the board keeps, by webhook; a webhook whose secret is in a variable has none here. */
  async keptSecrets(): Promise<Record<string, string>> {
    const kept = (await this.webhooks.list()).flatMap((file) =>
      'webhook' in file && file.webhook.secretEnv === undefined ? [[file.name, file.webhook.secret] as const] : [],
    );
    return Object.fromEntries(kept);
  }

  /** Keeps the secret for the webhook, as the board keeps the ones it makes. */
  async keepSecret(name: string, secret: string): Promise<void> {
    if (!(await this.webhooks.list()).some((file) => file.name === name)) {
      throw new Error('its webhook was not restored');
    }
    await this.webhooks.keepSecret(name, secret);
  }

  /** Why each named schedule or webhook file cannot be used now, as `name: why`. */
  async problems(names: ReadonlySet<string>): Promise<string[]> {
    const files = [...(await this.schedules.list()), ...(await this.webhooks.list())];
    return files.flatMap((file) =>
      'problem' in file && names.has(file.name) ? [`${file.name}: ${file.problem}`] : [],
    );
  }
}

/** This board's settings, as a backup holds them. */
@Injectable()
export class BoardSettingsReader {
  constructor(
    private readonly auto: AutoSettingStore,
    private readonly limits: LimitStore,
    private readonly projects: ProjectStore,
    private readonly triggers: TriggerFiles,
  ) {}

  /** Auto, the limits, the active projects, and the schedule and webhook files that can be read. */
  async settings(): Promise<BoardSettings> {
    const projects = this.projects
      .list()
      .filter((p) => !p.archived)
      .map(
        ({
          id,
          name,
          description,
          folder,
          color,
          issues,
          toolServers,
          toolchains,
          buildPerTask,
          services,
          review,
        }) => ({
          ...{ id, name, description, folder },
          ...(color === undefined ? {} : { color }),
          ...{ issues, toolServers: [...toolServers], toolchains: [...toolchains], buildPerTask },
          ...{ services: [...services], review },
        }),
      );
    return {
      auto: this.auto.on(),
      limits: this.limits.saved(),
      projects,
      schedules: await this.triggers.scheduleFields(),
      webhooks: await this.triggers.webhookFields(),
    };
  }
}

/** This board's secrets: the webhook secrets it keeps and its env file, read, locked and unlocked. */
@Injectable()
export class BoardSecrets {
  constructor(
    private readonly triggers: TriggerFiles,
    private readonly envFile: EnvFileStore,
    private readonly box: SecretBox,
  ) {}

  async read(): Promise<BackupSecrets> {
    return { webhooks: await this.triggers.keptSecrets(), env: await this.envFile.read() };
  }

  /** This board's secrets, locked with the passphrase. */
  async seal(passphrase: string): Promise<SealedSecrets> {
    return this.box.seal(JSON.stringify(await this.read()), passphrase);
  }

  /** A backup's secrets, refused when the passphrase does not open them. */
  async open(sealed: SealedSecrets, passphrase: string): Promise<BackupSecrets> {
    const plain = await this.box.open(sealed, passphrase);
    if (plain === undefined) throw new DomainError('That passphrase does not open this backup’s secrets');
    try {
      return readSecrets(JSON.parse(plain));
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError('This backup’s secrets cannot be read');
    }
  }

  /** Gives a webhook the secret the board kept for it on another Mac. */
  async restoreWebhook(name: string, secret: string): Promise<void> {
    await this.triggers.keepSecret(name, secret);
  }

  /** Sets the env file's variables given. The board reads them at its next start. */
  async writeEnv(values: Readonly<Record<string, string>>): Promise<void> {
    await this.envFile.write(values);
  }
}
