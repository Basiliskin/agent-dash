import { Injectable } from '@nestjs/common';
import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { AgentLimitValues, DefaultLimitValues, LimitsView } from '@agent-board/events';
import type { EventContext } from '../domain/card.js';
import { saveAgentLimits, saveDefaultLimits, type LimitsChange, type SavedLimits } from '../domain/limits.js';
import { CardAccess } from './card-access.js';
import { Limits } from './limits.js';
import { AgentFiles, TaskRunner } from './ports.js';

/** The user sets the default limits. A key left out follows the server. */
export class SaveDefaultLimitsCommand {
  constructor(readonly values: DefaultLimitValues) {}
}

/** The user sets one agent's limits. A key left out follows its agent.json, else the defaults. */
export class SaveAgentLimitsCommand {
  constructor(
    readonly agent: string,
    readonly values: AgentLimitValues,
  ) {}
}

/** The default limits and each agent's: the Settings page. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetLimitsQuery {}

/**
 * Saves a change of limits, then gives every running session its agent's time limit now in force. Cost limits are
 * read when a session ends, so they apply at once too; a turn limit is fixed when `claude` starts, so a new one
 * applies from the task's next start or resume.
 */
@Injectable()
export class LimitChanges {
  constructor(
    private readonly cards: CardAccess,
    private readonly files: AgentFiles,
    private readonly limits: Limits,
    private readonly runner: TaskRunner,
  ) {}

  /** Saves the change `decide` makes from the limits saved so far. */
  async apply(decide: (saved: SavedLimits, ctx: EventContext) => LimitsChange): Promise<LimitsView> {
    this.limits.save(decide(this.limits.saved(), this.cards.context()));
    const running = this.cards.all().flatMap((card) => card.tasks.filter((task) => task.status === 'running'));
    const files = await this.files.list();
    for (const task of running) {
      const file = files.find((f) => f.name === task.agent);
      if (file) this.runner.retime(task.id, this.limits.profile(file).timeLimitMinutes);
    }
    return this.limits.view(files);
  }
}

@CommandHandler(SaveDefaultLimitsCommand)
export class SaveDefaultLimitsHandler implements ICommandHandler<SaveDefaultLimitsCommand, LimitsView> {
  constructor(private readonly changes: LimitChanges) {}

  execute({ values }: SaveDefaultLimitsCommand): Promise<LimitsView> {
    return this.changes.apply((saved, ctx) => saveDefaultLimits(saved, values, ctx));
  }
}

@CommandHandler(SaveAgentLimitsCommand)
export class SaveAgentLimitsHandler implements ICommandHandler<SaveAgentLimitsCommand, LimitsView> {
  constructor(
    private readonly changes: LimitChanges,
    private readonly files: AgentFiles,
  ) {}

  async execute({ agent, values }: SaveAgentLimitsCommand): Promise<LimitsView> {
    await this.files.file(agent);
    return this.changes.apply((saved, ctx) => saveAgentLimits(saved, agent, values, ctx));
  }
}

@QueryHandler(GetLimitsQuery)
export class GetLimitsHandler implements IQueryHandler<GetLimitsQuery, LimitsView> {
  constructor(
    private readonly limits: Limits,
    private readonly files: AgentFiles,
  ) {}

  async execute(): Promise<LimitsView> {
    return this.limits.view(await this.files.list());
  }
}
