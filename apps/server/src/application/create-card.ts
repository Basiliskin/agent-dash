import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardSummaryView, CardWork, NewTask } from '@agent-board/events';
import { createCard } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { AgentCatalog, TemplateCatalog, WorkFolders } from './ports.js';

/** The agent a card gets when the user picks neither a template nor an agent. */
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

export class CreateCardCommand {
  constructor(readonly input: CreateCardInput) {}
}

/**
 * Creates a card in Backlog with a template's chain of tasks, or one task for the chosen agent. General work gets
 * its folder at once, so input files can be dropped in before the card runs.
 */
@CommandHandler(CreateCardCommand)
export class CreateCardHandler implements ICommandHandler<CreateCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly agents: AgentCatalog,
    private readonly templates: TemplateCatalog,
    private readonly folders: WorkFolders,
  ) {}

  async execute(command: CreateCardCommand): Promise<CardSummaryView> {
    const { template, agent, ...card } = command.input;
    const tasks = await this.tasks(card.title, { template, agent });
    // Refuses an agent that has no folder, before anything is recorded.
    await Promise.all(tasks.map((t) => this.agents.profile(t.agent)));
    const change = createCard(
      { ...card, tasks, ...(template === undefined ? {} : { template }) },
      this.cards.context(),
    );
    // The folder comes first: a card that is saved can count on having it.
    if (card.work.kind === 'general') await this.folders.create(change.card.id);
    return toSummaryView(this.cards.save(change));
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
