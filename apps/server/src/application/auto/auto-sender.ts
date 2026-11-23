import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { CardId } from '@agent-board/events';
import type { AutoReply } from '../../domain/auto.js';
import { AnswerQuestionsCommand } from '../answer-questions.js';
import { CardAccess } from '../card-access.js';
import { MergePullRequestCommand } from '../merge-pull-request.js';
import { ApproveCardCommand, RejectCardCommand } from '../review-card.js';
import { UpdatePullRequestCommand } from '../update-pull-request.js';

/** Sends Auto's reply as the command the user's own button sends, marked as Auto's. */
@Injectable()
export class AutoSender {
  constructor(
    private readonly cards: CardAccess,
    private readonly commands: CommandBus,
  ) {}

  async send(cardId: CardId, reply: AutoReply): Promise<void> {
    await this.cards.asAuto(cardId, () => this.commands.execute(commandFor(cardId, reply)));
  }
}

function commandFor(cardId: CardId, reply: AutoReply): object {
  switch (reply.kind) {
    case 'answer':
      return new AnswerQuestionsCommand(cardId, reply.answers);
    case 'approve':
      return new ApproveCardCommand(cardId);
    case 'send_back':
      return new RejectCardCommand(cardId, reply.comment);
    case 'update_from_main':
      return new UpdatePullRequestCommand(cardId);
    case 'merge':
      return new MergePullRequestCommand(cardId);
  }
}
