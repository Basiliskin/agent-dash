import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { pullRequestMerged, pullRequestToMerge } from '../domain/merge.js';
import { planRulesCheck, RULES_CHECK_TEMPLATE, RULES_CHECK_TITLE, type RulesCheckPlan } from '../domain/rules-check.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { ChainPicker } from './new-cards.js';
import { ProjectStore, Publisher } from './ports.js';

/**
 * The user lands a Done card's pull request from the board: squash-merged into the default branch. The merged card
 * joins its project's rule check card in Backlog, or makes one, unless the merge is skipped for rule checks.
 */
export class MergePullRequestCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(MergePullRequestCommand)
export class MergePullRequestHandler implements ICommandHandler<MergePullRequestCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly publisher: Publisher,
    private readonly chains: ChainPicker,
    private readonly projects: ProjectStore,
  ) {}

  /**
   * A decision, so a second click waits and is then refused. GitHub merges first: a refusal records nothing. Once
   * merged, nothing stops the merge being recorded: a build chain that cannot be read only skips the rule check.
   */
  execute({ cardId }: MergePullRequestCommand): Promise<CardSummaryView> {
    return this.cards.decide(cardId, async () => {
      const card = this.cards.load(cardId);
      const { pullRequestUrl } = pullRequestToMerge(card);
      const { files } = await this.publisher.merge(pullRequestToMerge(card));
      const chain = await this.chains
        .tasks(RULES_CHECK_TITLE, { template: RULES_CHECK_TEMPLATE, agent: undefined })
        .catch((error: unknown) => ({ problem: `The build chain could not be read: ${messageOf(error)}` }));
      // From here to the save nothing waits, so two merges cannot both make a rule check card.
      const merged = this.cards.load(cardId);
      const project = merged.projectId === undefined ? undefined : this.projects.get(merged.projectId);
      const plan: RulesCheckPlan = {
        merged,
        pullRequestUrl,
        files,
        ...(project ? { project } : {}),
        cards: this.cards.all(),
        chain,
      };
      const ctx = this.cards.context();
      const { outcome, changes } = planRulesCheck(plan, ctx);
      const change = pullRequestMerged(merged, ctx, outcome);
      this.cards.saveAll([change, ...changes]);
      return toSummaryView(change.card);
    });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
