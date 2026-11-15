import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { answerQuestions, buildAnswersPrompt } from '../domain/questions.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { ChainPolicy } from './chain-policy.js';
import { TaskLauncher } from './task-launcher.js';

/** The user answers the questions a card's agent asked, one answer for each, in order. */
export class AnswerQuestionsCommand {
  constructor(
    readonly cardId: CardId,
    readonly answers: readonly string[],
  ) {}
}

/**
 * Needs review → Running: the asking task's session continues with the answers, at once, like a send-back. The
 * card's cost limit applies, since the session costs more.
 */
@CommandHandler(AnswerQuestionsCommand)
export class AnswerQuestionsHandler implements ICommandHandler<AnswerQuestionsCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly launcher: TaskLauncher,
    private readonly chain: ChainPolicy,
  ) {}

  execute({ cardId, answers }: AnswerQuestionsCommand): Promise<CardSummaryView> {
    return this.cards.decide(cardId, () => {
      const card = this.cards.load(cardId);
      this.chain.requireCostRoom(card);
      const { task, answered, ...change } = answerQuestions(card, answers, this.cards.context());
      const running = this.cards.save(change);
      void this.launcher.resume(running, task, buildAnswersPrompt(answered));
      return Promise.resolve(toSummaryView(running));
    });
  }
}
