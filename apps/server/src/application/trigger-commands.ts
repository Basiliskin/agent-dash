import { Injectable } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { ScheduleFields, TriggerFields } from '@agent-board/events';
import { DomainError, type EventContext } from '../domain/card.js';
import {
  scheduleFields,
  scheduleSaved,
  triggerChanged,
  triggerFields,
  triggerName,
  webhookSaved,
} from '../domain/triggers.js';
import { ChainPicker } from './new-cards.js';
import { CardAccess } from './card-access.js';
import { ScheduleCatalog, TriggerLog, WebhookCatalog } from './ports.js';
import { Projects } from './projects.js';

/** There is no schedule or webhook file by that name. */
export class TriggerNotFoundError extends Error {
  constructor(kind: 'schedule' | 'webhook', name: string) {
    super(`There is no ${kind} named ${name}`);
    this.name = 'TriggerNotFoundError';
  }
}

/** Makes `schedules/<name>.json`, or changes the one there (`created` false). */
export class SaveScheduleCommand {
  constructor(
    readonly name: string,
    readonly fields: ScheduleFields,
    readonly created: boolean,
  ) {}
}

/**
 * Makes `webhooks/<name>.json`, or changes the one there. A new webhook gets a secret the board keeps, unless a
 * restore names the variable that holds it (`secretEnv`).
 */
export class SaveWebhookCommand {
  constructor(
    readonly name: string,
    readonly fields: TriggerFields,
    readonly created: boolean,
    /** The variable holding the secret; `null` for one the board keeps; left out to keep what the file says. */
    readonly secretEnv?: string | null,
  ) {}
}

/** Deletes a schedule's or webhook's file. The cards it made stay on the board. */
export class DeleteTriggerCommand {
  constructor(
    readonly kind: 'schedule' | 'webhook',
    readonly name: string,
  ) {}
}

/** Makes a webhook a new secret, kept by the board; the old one stops working. */
export class MakeWebhookSecretCommand {
  constructor(readonly name: string) {}
}

/** Checks a schedule's or webhook's card as a new card would be checked, and dates its events. */
@Injectable()
export class TriggerChecks {
  constructor(
    private readonly chains: ChainPicker,
    private readonly projects: Projects,
    private readonly cards: CardAccess,
  ) {}

  /** Refuses a card that could not be made: an unknown template or agent, or a missing or archived project. */
  async card<T extends TriggerFields>(fields: T): Promise<T> {
    await this.chains.tasks(fields.title, { template: fields.template, agent: fields.agent });
    const problem = fields.project === undefined ? undefined : this.projects.problemWith(fields.project);
    if (problem !== undefined) throw new DomainError(problem);
    return fields;
  }

  context(): EventContext {
    return this.cards.context();
  }
}

/**
 * What every change to a schedule or webhook file shares: its name, its card checked, the file written first and
 * then its event, as a lesson writes `role.md` before its event.
 */
@Injectable()
abstract class TriggerChange {
  constructor(
    protected readonly schedules: ScheduleCatalog,
    protected readonly webhooks: WebhookCatalog,
    protected readonly log: TriggerLog,
    protected readonly checks: TriggerChecks,
  ) {}

  /** Refuses a missing file when changing one, and a taken name when making one. */
  protected async named(kind: 'schedule' | 'webhook', name: string, created: boolean): Promise<string> {
    const files = await (kind === 'schedule' ? this.schedules : this.webhooks).list();
    const exists = files.some((file) => file.name === triggerName(name));
    if (created && exists) throw new DomainError(`There is already a ${kind} named ${name}`);
    if (!created && !exists) throw new TriggerNotFoundError(kind, name);
    return name;
  }
}

@CommandHandler(SaveScheduleCommand)
export class SaveScheduleHandler extends TriggerChange implements ICommandHandler<SaveScheduleCommand, void> {
  async execute({ name, fields, created }: SaveScheduleCommand): Promise<void> {
    await this.named('schedule', name, created);
    const checked = await this.checks.card(scheduleFields(fields));
    await this.schedules.save(name, checked);
    this.log.append(scheduleSaved(name, checked, created, this.checks.context()));
  }
}

@CommandHandler(SaveWebhookCommand)
export class SaveWebhookHandler extends TriggerChange implements ICommandHandler<SaveWebhookCommand, void> {
  async execute({ name, fields, created, secretEnv }: SaveWebhookCommand): Promise<void> {
    await this.named('webhook', name, created);
    const checked = await this.checks.card(triggerFields(fields));
    const was = created ? undefined : await this.webhooks.secretEnv(name);
    // A new webhook, or one whose secret leaves its variable, gets a secret the board keeps.
    const made = (secretEnv === null || (secretEnv === undefined && created)) && (created || was !== undefined);
    if (made) await this.webhooks.makeSecret(name);
    await this.webhooks.save(name, checked, secretEnv);
    const ctx = this.checks.context();
    this.log.append(webhookSaved(name, checked, created, ctx));
    if (made) this.log.append(triggerChanged('webhook.secret_made', name, ctx));
  }
}

@CommandHandler(DeleteTriggerCommand)
export class DeleteTriggerHandler extends TriggerChange implements ICommandHandler<DeleteTriggerCommand, void> {
  async execute({ kind, name }: DeleteTriggerCommand): Promise<void> {
    await this.named(kind, name, false);
    await (kind === 'schedule' ? this.schedules : this.webhooks).remove(name);
    this.log.append(
      triggerChanged(kind === 'schedule' ? 'schedule.deleted' : 'webhook.deleted', name, this.checks.context()),
    );
  }
}

@CommandHandler(MakeWebhookSecretCommand)
export class MakeWebhookSecretHandler extends TriggerChange implements ICommandHandler<MakeWebhookSecretCommand, void> {
  async execute({ name }: MakeWebhookSecretCommand): Promise<void> {
    await this.named('webhook', name, false);
    const secretEnv = await this.webhooks.secretEnv(name);
    if (secretEnv !== undefined) {
      throw new DomainError(
        `Its secret is the server's ${secretEnv}; change it there, or remove secretEnv from the file`,
      );
    }
    await this.webhooks.makeSecret(name);
    this.log.append(triggerChanged('webhook.secret_made', name, this.checks.context()));
  }
}
