import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { approveCard, pullRequestText, rejectCard, reviewedTask, taskToApprove } from '../domain/review.js';
import { buildRejectionPrompt } from '../domain/task-prompt.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { Publisher, Workspaces } from './ports.js';
import { TaskLauncher } from './task-launcher.js';

/** The user approves a card in Needs review. */
export class ApproveCardCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(ApproveCardCommand)
export class ApproveCardHandler implements ICommandHandler<ApproveCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly publisher: Publisher,
    private readonly workspaces: Workspaces,
  ) {}

  /** Publishes first: if the push fails, the card stays in Needs review and nothing is recorded. */
  async execute(command: ApproveCardCommand): Promise<CardSummaryView> {
    const card = await Promise.resolve(command.cardId).then((id) => this.cards.load(id));
    const task = taskToApprove(card);
    const published = await this.publisher.publish({
      repoPath: card.repoPath,
      branch: task.branch,
      ...pullRequestText(card),
    });
    const done = this.cards.save(approveCard(card, published, this.cards.context()));
    // The work is in the branch now; a worktree that cannot be removed is only clutter, not a failed approval.
    await this.workspaces
      .remove({ repoPath: card.repoPath, worktreePath: task.worktreePath, branch: task.branch })
      .catch(() => undefined);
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
  ) {}

  execute(command: RejectCardCommand): Promise<CardSummaryView> {
    return Promise.resolve(command.cardId).then((id) => {
      const card = this.cards.load(id);
      const running = this.cards.save(rejectCard(card, command.comment, this.cards.context()));
      void this.launcher.resume(running, reviewedTask(card), buildRejectionPrompt(command.comment));
      return toSummaryView(running);
    });
  }
}
