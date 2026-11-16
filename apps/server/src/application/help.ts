import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { HelpArticleView, HelpStepView } from '@agent-board/events';
import { checklist, GETTING_STARTED, sortArticles } from '../domain/help.js';
import { CardAccess } from './card-access.js';
import { ProjectStore } from './ports.js';

/** The help articles, read from their Markdown files. Never written. */
export abstract class HelpArticles {
  /** Every article, in no particular order. Rejects, naming the file, when one has a bad header. */
  abstract list(): Promise<HelpArticleView[]>;
}

/** What the board can find out about this machine for the Getting started checklist. */
export abstract class SetupChecks {
  /** `claude` runs. */
  abstract claude(): Promise<boolean>;
  /** `gh` is logged in to GitHub. */
  abstract github(): Promise<boolean>;
}

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetHelpQuery {}

/** Every help article, in the Help page's contents order. */
@QueryHandler(GetHelpQuery)
export class GetHelpHandler implements IQueryHandler<GetHelpQuery, HelpArticleView[]> {
  constructor(private readonly articles: HelpArticles) {}

  async execute(): Promise<HelpArticleView[]> {
    return sortArticles(await this.articles.list());
  }
}

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetGettingStartedQuery {}

/**
 * The Getting started checklist, each step ticked by what the board sees: Claude Code runs, a project exists, a card
 * was ever made, a task ever started and a card ever reached Done. Deleted and archived cards count.
 */
@QueryHandler(GetGettingStartedQuery)
export class GetGettingStartedHandler implements IQueryHandler<GetGettingStartedQuery, HelpStepView[]> {
  constructor(
    private readonly articles: HelpArticles,
    private readonly checks: SetupChecks,
    private readonly cards: CardAccess,
    private readonly projects: ProjectStore,
  ) {}

  async execute(): Promise<HelpStepView[]> {
    const [articles, claude, github] = await Promise.all([
      this.articles.list(),
      this.checks.claude(),
      this.checks.github(),
    ]);
    const article = articles.find((a) => a.id === GETTING_STARTED);
    if (article === undefined) return [];
    const cards = this.cards.all();
    return checklist(article.body, {
      claude,
      github,
      projects: this.projects.list().filter((p) => !p.archived).length,
      cardMade: cards.length > 0,
      taskStarted: cards.some((c) => c.tasks.some((t) => t.status !== 'pending' && t.status !== 'cancelled')),
      cardReviewed: cards.some((c) => c.column === 'done'),
    });
  }
}
