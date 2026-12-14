import { Injectable } from '@nestjs/common';
import type { CardWork, IssueLink, ChainStep, ProjectId, ScheduledRun, WebhookCall } from '@agent-board/events';
import { createCard, moveCardToReady, SERVER, type Change } from '../domain/card.js';
import { chainSteps } from '../domain/new-template.js';
import { withReviewSteps } from '../domain/review-steps.js';
import type { NewChain } from '../domain/ticket-cards.js';
import { changesFiles } from './chain-policy.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog, TemplateCatalog, WorkFolders, type CardSpec } from './ports.js';
import { Projects, type CardPlace } from './projects.js';

/** The agent a card gets when neither a template nor an agent is picked. */
export const DEFAULT_AGENT = 'builder';

export interface CreateCardInput {
  readonly title: string;
  readonly goal: string;
  readonly work: CardWork;
  /** The project to work in: repo work takes its folder. Without one, repo work joins the project for its folder. */
  readonly projectId?: ProjectId;
  /** A chain template; the card gets its tasks. */
  readonly template?: string;
  /** A single agent; the card gets one task for it. Ignored when a template is given. */
  readonly agent?: string;
  /** A chain composed for this card alone, given without a template or an agent. */
  readonly tasks?: readonly ChainStep[];
  /** Merge the card's pull request by itself once GitHub can and every check passed. */
  readonly autoMerge?: boolean;
}

/** How a new card's chain is picked: a template, one agent, or a chain composed for it alone. */
export interface ChainPick {
  readonly template?: string | undefined;
  readonly agent?: string | undefined;
  readonly tasks?: readonly ChainStep[] | undefined;
}

/** What made a card, when the server rather than the user made it. */
export interface CardOrigin {
  readonly scheduledRun?: ScheduledRun;
  readonly issue?: IssueLink;
  readonly webhookCall?: WebhookCall;
}

/**
 * Picks a new card's chain: a composed chain, a template's tasks, or one task for the chosen agent. Every agent's
 * folder must exist.
 */
@Injectable()
export class ChainPicker {
  constructor(
    private readonly agents: AgentCatalog,
    private readonly templates: TemplateCatalog,
    private readonly projects: Projects,
  ) {}

  /** A single agent's task carries the card's title. Refuses an agent that has no folder. */
  async tasks(title: string, pick: ChainPick): Promise<ChainStep[]> {
    const tasks =
      pick.tasks !== undefined
        ? chainSteps(pick.tasks)
        : pick.template === undefined
          ? [{ agent: pick.agent ?? DEFAULT_AGENT, title }]
          : [...(await this.templates.template(pick.template)).tasks];
    await Promise.all(tasks.map((t) => this.agents.profile(t.agent)));
    return tasks;
  }

  /**
   * A repo card's chain with its project's review steps, and the strictness its project holds it to, as the project
   * has them now. General work and a card in no project get neither. Refuses a step whose agent has no folder.
   */
  async reviewed(tasks: readonly ChainStep[], place: CardPlace): Promise<NewChain> {
    if (place.work.kind !== 'repo' || place.projectId === undefined) return { tasks };
    const { steps, strictness } = this.projects.get(place.projectId).review;
    const names = [...new Set([...tasks, ...steps].map((t) => t.agent))];
    const known = await Promise.all(names.map(async (name) => ({ name, profile: await this.agents.profile(name) })));
    const rules = {
      changesFiles: (agent: string) => known.some((k) => k.name === agent && changesFiles(k.profile)),
      makesCards: (agent: string) => known.some((k) => k.name === agent && k.profile.makesCards !== undefined),
    };
    return { tasks: withReviewSteps(tasks, steps, rules), strictness };
  }

  /** Whether a card from the template sets up its project: only repo work in a project can. */
  async setsUp(template: string | undefined, place: CardPlace): Promise<{ setsUpProject?: true }> {
    if (template === undefined || place.work.kind !== 'repo' || place.projectId === undefined) return {};
    return (await this.templates.template(template)).setsUpProject ? { setsUpProject: true } : {};
  }

  /** Refuses a name that is neither a template nor an agent with a folder. */
  async check(name: string): Promise<void> {
    const chain = await this.chainFor(name);
    await this.tasks(name, chain);
  }

  /** A name picked outside the form, as on an issue's label: the template by that name, or else the agent. */
  async chainFor(name: string): Promise<{ template: string } | { agent: string }> {
    const templates = await this.templates.list();
    return templates.some((t) => t.name === name) ? { template: name } : { agent: name };
  }
}

/**
 * Makes a new card's change, not yet saved: a template's chain of tasks, or one task for the chosen agent. General
 * work gets its folder first, so a card that is saved can count on having it.
 */
@Injectable()
export class NewCards {
  constructor(
    private readonly cards: CardAccess,
    private readonly chains: ChainPicker,
    private readonly folders: WorkFolders,
    private readonly projects: Projects,
  ) {}

  /** A schedule run, an issue or a webhook call, when the server rather than the user is making the card. */
  async change(input: CreateCardInput, origin: CardOrigin = {}): Promise<Change> {
    const { template, agent, tasks: composed, projectId, work, ...rest } = input;
    const card = { ...rest, ...this.projects.placeFor(work, projectId) };
    // Refuses an agent that has no folder, before anything is recorded.
    const picked = await this.chains.tasks(card.title, { template, agent, tasks: composed });
    const { tasks, ...held } = await this.chains.reviewed(picked, card);
    const change = createCard(
      {
        ...card,
        tasks,
        ...held,
        ...(await this.chains.setsUp(template, card)),
        ...(template === undefined ? {} : { template }),
        ...origin,
      },
      this.cards.context(),
    );
    if (card.work.kind === 'general') await this.folders.create(change.card.id);
    return change;
  }

  /**
   * A card the server makes and moves straight to Ready, as one change: it is never seen in Backlog, and both
   * events land in one transaction.
   */
  async readyChange(spec: CardSpec, origin: CardOrigin): Promise<Change> {
    const { project, ...rest } = spec;
    const input = project === undefined ? rest : { ...rest, projectId: this.projects.named(project).id };
    const made = await this.change(input, origin);
    const ready = moveCardToReady(made.card, this.cards.context(), SERVER);
    return { card: ready.card, events: [...made.events, ...ready.events] };
  }

  /** Why a card from a schedule or webhook file cannot be made now, because of the project it names. */
  specProblem(spec: CardSpec): string | undefined {
    return spec.project === undefined ? undefined : this.projects.problemWith(spec.project);
  }

  /** A name picked outside the form, as on an issue's label: the template by that name, or else the agent. */
  chainFor(name: string): Promise<{ template: string } | { agent: string }> {
    return this.chains.chainFor(name);
  }
}
