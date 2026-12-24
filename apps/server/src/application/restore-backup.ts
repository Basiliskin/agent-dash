import { Injectable } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type {
  BackupEvent,
  BackupProject,
  ProjectId,
  ProjectView,
  RestoreResultView,
  RestoreTake,
  TriggerEvent,
} from '@agent-board/events';
import type { EventContext } from '../domain/card.js';
import { boardRestored, projectParts, withServices, type FullProject, type ProjectPart } from '../domain/backup.js';
import { restorePlan, restoreTodo, type RestoreStep } from '../domain/restore-plan.js';
import { triggerChanged } from '../domain/triggers.js';
import { SaveAutoSettingCommand } from './auto/auto-commands.js';
import { BackupOpener } from './backup.js';
import { BoardSecrets, TriggerFiles } from './backup-reading.js';
import { CardAccess } from './card-access.js';
import { SaveAgentLimitsCommand, SaveDefaultLimitsCommand } from './limit-commands.js';
import { TriggerLog } from './ports.js';
import {
  CreateProjectCommand,
  EditProjectCommand,
  SetProjectColorCommand,
  SetProjectIssuesCommand,
  SetProjectReviewCommand,
  SetProjectServicesCommand,
  SetProjectToolchainsCommand,
  SetProjectToolServersCommand,
} from './project-commands.js';
import { Projects } from './projects.js';
import { SaveScheduleCommand, SaveWebhookCommand } from './trigger-commands.js';

/** The user restores the items they took from a backup; a new project gets the folder they gave. */
export class RestoreBackupCommand {
  constructor(
    readonly file: unknown,
    readonly passphrase: string | undefined,
    readonly takes: readonly RestoreTake[],
  ) {}
}

/**
 * Makes each step of a restore through the command the board's own pages use, so each change is checked and recorded
 * as if the user made it there.
 */
@Injectable()
export class RestoreSteps {
  constructor(
    private readonly commands: CommandBus,
    private readonly projects: Projects,
    private readonly secrets: BoardSecrets,
  ) {}

  async make(step: RestoreStep): Promise<void> {
    switch (step.kind) {
      case 'auto':
        return this.run(new SaveAutoSettingCommand(step.on));
      case 'default-limits':
        return this.run(new SaveDefaultLimitsCommand(step.values));
      case 'agent-limits':
        return this.run(new SaveAgentLimitsCommand(step.agent, step.values));
      case 'project':
        return this.project(step.project, step.folder, step.hereId);
      case 'schedule':
        return this.run(new SaveScheduleCommand(step.name, step.fields, step.created));
      case 'webhook': {
        const { fields, secretEnv } = step.webhook;
        return this.run(new SaveWebhookCommand(step.name, fields, step.created, secretEnv ?? null));
      }
      case 'env':
        return this.secrets.writeEnv(step.values);
      case 'webhook-secret':
        return this.secrets.restoreWebhook(step.webhook, step.secret);
    }
  }

  /** Makes the project when this board has none by its name, then sets each part that differs from the backup's. */
  private async project(backup: BackupProject, folder: string, hereId: ProjectId | undefined): Promise<void> {
    const fields = { name: backup.name, description: backup.description, folder };
    const id =
      hereId ?? (await this.commands.execute<CreateProjectCommand, ProjectView>(new CreateProjectCommand(fields))).id;
    const mine = this.projects.view(this.projects.get(id));
    const wanted = withServices(backup, mine);
    const parts = projectParts(mine, wanted);
    try {
      for (const part of parts) await this.run(projectCommand(part, id, wanted, folder));
    } catch (error) {
      const done = hereId === undefined ? 'made, but not all its settings were restored' : 'restored in part';
      throw new Error(`${done}: ${(error as Error).message}`, { cause: error });
    }
  }

  private async run(command: object): Promise<void> {
    await this.commands.execute(command);
  }
}

function projectCommand(part: ProjectPart, id: ProjectId, backup: FullProject, folder: string): object {
  switch (part) {
    case 'fields':
      return new EditProjectCommand(id, { name: backup.name, description: backup.description, folder });
    case 'color':
      return new SetProjectColorCommand(id, backup.color);
    case 'issues':
      return new SetProjectIssuesCommand(id, backup.issues);
    case 'toolServers':
      return new SetProjectToolServersCommand(id, backup.toolServers);
    case 'toolchains':
      return new SetProjectToolchainsCommand(id, { toolchains: backup.toolchains, buildPerTask: backup.buildPerTask });
    case 'services':
      return new SetProjectServicesCommand(id, backup.services);
    case 'review':
      return new SetProjectReviewCommand(id, backup.review);
  }
}

/** Appends a restore's events, dated and numbered as every other change is. */
@Injectable()
export class BackupRecord {
  constructor(
    private readonly cards: CardAccess,
    private readonly log: TriggerLog,
  ) {}

  append(make: (ctx: EventContext) => readonly (TriggerEvent | BackupEvent)[]): void {
    for (const event of make(this.cards.context())) this.log.append(event);
  }
}

@CommandHandler(RestoreBackupCommand)
export class RestoreBackupHandler implements ICommandHandler<RestoreBackupCommand, RestoreResultView> {
  constructor(
    private readonly opener: BackupOpener,
    private readonly steps: RestoreSteps,
    private readonly triggers: TriggerFiles,
    private readonly record: BackupRecord,
  ) {}

  /**
   * Restores what the user took, one item at a time: an item the board refuses is reported with why, and the rest go
   * on. Nothing on this board is deleted. One event records the whole restore, after each item's own.
   */
  async execute({ file, passphrase, takes }: RestoreBackupCommand): Promise<RestoreResultView> {
    const opened = await this.opener.open(file, passphrase);
    const plan = restorePlan(opened, takes);
    const done: RestoreStep[] = [];
    const failed = [...plan.refused];
    // Webhooks whose own step failed, by name: a schedule or project of the same name is another thing.
    const failedWebhooks = new Set<string>();
    for (const step of plan.steps) {
      try {
        if (step.kind === 'webhook-secret' && failedWebhooks.has(step.webhook)) {
          throw new Error('its webhook was not restored');
        }
        await this.steps.make(step);
        done.push(step);
      } catch (error) {
        if (step.kind === 'webhook') failedWebhooks.add(step.name);
        failed.push({ name: step.name, reason: (error as Error).message });
      }
    }
    const restored = done.map((step) => step.name);
    this.record.append((ctx) => [
      ...done.flatMap((step) =>
        step.kind === 'webhook-secret' ? [triggerChanged('webhook.secret_restored', step.webhook, ctx)] : [],
      ),
      boardRestored(
        opened.file.madeAt,
        restored,
        failed.map((f) => f.name),
        ctx,
      ),
    ]);
    const names = new Set(
      done.flatMap((step) => (step.kind === 'schedule' || step.kind === 'webhook' ? [step.name] : [])),
    );
    const todo = [...restoreTodo(opened.file, done), ...(await this.triggers.problems(names))];
    return { restored, failed, todo };
  }
}
