import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { BranchUpdateView, CardId, CardSummaryView, PullRequestView } from '@agent-board/events';
import { runningTask, type Card } from '../domain/card.js';
import {
  branchUpdated,
  conflictTask,
  pullRequestToMerge,
  pullRequestToUpdate,
  reopenForConflicts,
} from '../domain/merge.js';
import { rejectionTarget, workedTask } from '../domain/review.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { ChainPolicy } from './chain-policy.js';
import { Publisher } from './ports.js';
import { TaskLauncher } from './task-launcher.js';

/** A Done card's open pull request as GitHub sees it now: whether it can merge, and into which branch. */
export class GetPullRequestQuery {
  constructor(readonly cardId: CardId) {}
}

@QueryHandler(GetPullRequestQuery)
export class GetPullRequestHandler implements IQueryHandler<GetPullRequestQuery, PullRequestView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly publisher: Publisher,
  ) {}

  async execute({ cardId }: GetPullRequestQuery): Promise<PullRequestView> {
    const ref = pullRequestToMerge(this.cards.load(cardId));
    const { state, mergeable, base, checks } = await this.publisher.status(ref);
    return { url: ref.pullRequestUrl, state, mergeable, base, checks };
  }
}

/**
 * The user brings a Done card's pull request up to date with its base. A clean merge is pushed at once; conflicts
 * send the card back to Running with a new task, for the last agent that can change files, that resolves them.
 */
export class UpdatePullRequestCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(UpdatePullRequestCommand)
export class UpdatePullRequestHandler implements ICommandHandler<UpdatePullRequestCommand, BranchUpdateView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly publisher: Publisher,
    private readonly launcher: TaskLauncher,
    private readonly chain: ChainPolicy,
  ) {}

  /** A decision, so a second click waits for the first. Git works first: a failure records nothing. */
  execute({ cardId }: UpdatePullRequestCommand): Promise<BranchUpdateView> {
    return this.cards.decide(cardId, () => this.update(cardId));
  }

  private async update(cardId: CardId): Promise<BranchUpdateView> {
    const canChangeFiles = await this.chain.canChangeFiles();
    const card = this.cards.load(cardId);
    const { outcome, base } = await this.publisher.update(pullRequestToUpdate(card));
    if (outcome === 'up_to_date') return { outcome, base, card: toSummaryView(card) };
    if (outcome === 'updated') {
      return { outcome, base, card: toSummaryView(this.cards.save(branchUpdated(card, base, this.cards.context()))) };
    }
    return { outcome, base, card: this.reopen(card, base, rejectionTarget(card, canChangeFiles).agent) };
  }

  /** Adds the task that resolves the conflicts and starts it, as long as the card may still spend. */
  private reopen(card: Card, base: string, agent: string): CardSummaryView {
    this.chain.requireCostRoom(card);
    const task = conflictTask(this.cards.newId(), agent, base);
    const change = reopenForConflicts(card, task, this.launcher.plan(card, task), this.cards.context());
    const running = this.cards.save(change);
    void this.launcher.launch(running, workedTask(runningTask(running)));
    return toSummaryView(running);
  }
}
