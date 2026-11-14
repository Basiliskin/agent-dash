import { Injectable } from '@nestjs/common';
import type { CardWork, IssueLink, NewTask, ScheduledRun } from '@agent-board/events';
import { createCard, type Change } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog, TemplateCatalog, WorkFolders } from './ports.js';

/** The agent a card gets when neither a template nor an agent is picked. */
export const DEFAULT_AGENT = 'builder';

export interface CreateCardInput {
  readonly title: string;
  readonly goal: string;
  readonly work: CardWork;
  /** A chain template; the card gets its tasks. */
  readonly template?: string;
  /** A single agent; the card gets one task for it. Ignored when a template is given. */
  readonly agent?: string;
}

/**
 * Makes a new card's change, not yet saved: a template's chain of tasks, or one task for the chosen agent. General
 * work gets its folder first, so a card that is saved can count on having it.
 */
@Injectable()
export class NewCards {
  constructor(
    private readonly cards: CardAccess,
    private readonly agents: AgentCatalog,
    private readonly templates: TemplateCatalog,
    private readonly folders: WorkFolders,
  ) {}

  /** A schedule run or an issue, when the server rather than the user is making the card. */
  async change(
    input: CreateCardInput,
    origin: { scheduledRun?: ScheduledRun; issue?: IssueLink } = {},
  ): Promise<Change> {
    const { template, agent, ...card } = input;
    const tasks = await this.tasks(card.title, { template, agent });
    // Refuses an agent that has no folder, before anything is recorded.
    await Promise.all(tasks.map((t) => this.agents.profile(t.agent)));
    const change = createCard(
      {
        ...card,
        tasks,
        ...(template === undefined ? {} : { template }),
        ...origin,
      },
      this.cards.context(),
    );
    if (card.work.kind === 'general') await this.folders.create(change.card.id);
    return change;
  }

  /** A name picked outside the form, as on an issue's label: the template by that name, or else the agent. */
  async chainFor(name: string): Promise<{ template: string } | { agent: string }> {
    const templates = await this.templates.list();
    return templates.some((t) => t.name === name) ? { template: name } : { agent: name };
  }

  /** A single agent's task carries the card's title. */
  private async tasks(
    title: string,
    pick: { template: string | undefined; agent: string | undefined },
  ): Promise<readonly NewTask[]> {
    if (pick.template !== undefined) return (await this.templates.template(pick.template)).tasks;
    return [{ agent: pick.agent ?? DEFAULT_AGENT, title }];
  }
}
