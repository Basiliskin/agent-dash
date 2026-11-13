import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { cardSpendUsd, requireCostRoom } from '../domain/cost.js';
import type { CardId, CardSummaryView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { runningTask } from '../domain/card.js';
import {
  approveCard,
  continueChain,
  pullRequestText,
  rejectCard,
  rejectionTarget,
  taskToApprove,
  taskToContinueWith,
  workedTask,
} from '../domain/review.js';
import { buildRejectionPrompt } from '../domain/task-prompt.js';
import { CardAccess } from './card-access.js';
import { ChainPolicy } from './chain-policy.js';
import { toSummaryView } from './card-views.js';
import { Publisher, SessionLog } from './ports.js';
import { TaskLauncher } from './task-launcher.js';

/**
 * The user approves a card in Needs review. With plan edits that leave a task to run, the edits apply and
 * the chain continues. Otherwise the work is published and the card is done.
 */
export class ApproveCardCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(ApproveCardCommand)
export class ApproveCardHandler implements ICommandHandler<ApproveCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly publisher: Publisher,
    private readonly launcher: TaskLauncher,
    private readonly chain: ChainPolicy,
  ) {}

  async execute(command: ApproveCardCommand): Promise<CardSummaryView> {
    const card = await Promise.resolve(command.cardId).then((id) => this.cards.load(id));
    const next = taskToContinueWith(card);
    if (!next) return this.publish(card);
    const running = this.cards.save(continueChain(card, this.launcher.plan(card, next), this.cards.context()));
    void this.launcher.launch(running, workedTask(runningTask(running)));
    return toSummaryView(running);
  }

  /** Publishes first: if the push fails, the card stays in Needs review and nothing is recorded. */
  private async publish(card: Card): Promise<CardSummaryView> {
    const task = taskToApprove(card);
    const published = await this.publisher.publish({
      repoPath: card.repoPath,
      branch: task.branch,
      ...pullRequestText(card),
    });
    const done = this.cards.save(approveCard(card, published, this.cards.context()));
    await this.chain.removeWorktrees(card);
    return toSummaryView(done);
  }
}

/** The user rejects a card in Needs review, with a comment for the agent. */
export class RejectCardCommand {
  constructor(
    readonly cardId: CardId,
    readonly comment: string,
  ) {}
}

@CommandHandler(RejectCardCommand)
export class RejectCardHandler implements ICommandHandler<RejectCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly launcher: TaskLauncher,
    private readonly chain: ChainPolicy,
    private readonly log: SessionLog,
  ) {}

  async execute(command: RejectCardCommand): Promise<CardSummaryView> {
    const canChangeFiles = await this.chain.canChangeFiles();
    const card = this.cards.load(command.cardId);
    requireCostRoom(card.id, cardSpendUsd(this.log.listForCard(card.id)), this.chain.cardCostLimitUsd);
    const running = this.cards.save(rejectCard(card, command.comment, this.cards.context(), canChangeFiles));
    void this.launcher.resume(running, rejectionTarget(card, canChangeFiles), buildRejectionPrompt(command.comment));
    return toSummaryView(running);
  }
}
