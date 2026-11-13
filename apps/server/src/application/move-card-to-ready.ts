import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { moveCardToReady, nextTask, runningTask, startCard } from '../domain/card.js';
import { workedTask } from '../domain/review.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { TaskLauncher } from './task-launcher.js';

/** The user moves a card to Ready, which starts its first task straight away. */
export class MoveCardToReadyCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(MoveCardToReadyCommand)
export class MoveCardToReadyHandler implements ICommandHandler<MoveCardToReadyCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly launcher: TaskLauncher,
  ) {}

  execute(command: MoveCardToReadyCommand): Promise<CardSummaryView> {
    return Promise.resolve(command.cardId).then((id) => {
      const ready = this.cards.save(moveCardToReady(this.cards.load(id), this.cards.context()));
      const workspace = this.launcher.plan(ready, nextTask(ready), this.cards.newId());
      const running = this.cards.save(startCard(ready, workspace, this.cards.context()));
      // Setting up the worktree can take a while, so it runs after the answer is sent.
      void this.launcher.launch(running, workedTask(runningTask(running)));
      return toSummaryView(running);
    });
  }
}
