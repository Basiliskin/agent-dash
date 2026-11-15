import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { pullRequestMerged, pullRequestToMerge } from '../domain/merge.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { Publisher } from './ports.js';

/** The user lands a Done card's pull request from the board: squash-merged into the default branch. */
export class MergePullRequestCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(MergePullRequestCommand)
export class MergePullRequestHandler implements ICommandHandler<MergePullRequestCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly publisher: Publisher,
  ) {}

  /** A decision, so a second click waits and is then refused. GitHub merges first: a refusal records nothing. */
  execute({ cardId }: MergePullRequestCommand): Promise<CardSummaryView> {
    return this.cards.decide(cardId, async () => {
      const card = this.cards.load(cardId);
      await this.publisher.merge(pullRequestToMerge(card));
      return toSummaryView(this.cards.save(pullRequestMerged(card, this.cards.context())));
    });
  }
}
