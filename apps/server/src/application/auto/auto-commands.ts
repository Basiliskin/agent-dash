import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { AutoBoardView, CardId } from '@agent-board/events';
import { setCardAuto, setCardAutoMerge } from '../../domain/auto.js';
import { CardAccess } from '../card-access.js';
import { AutoReplies } from './auto-replies.js';
import { AutoState } from './auto-state.js';

/** The switch in Settings, and what Auto does with every card. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetAutoQuery {}

@QueryHandler(GetAutoQuery)
export class GetAutoHandler implements IQueryHandler<GetAutoQuery, AutoBoardView> {
  constructor(private readonly replies: AutoReplies) {}

  execute(): Promise<AutoBoardView> {
    return Promise.resolve(this.replies.view());
  }
}

/** The user turns Auto on or off in Settings, for every card that follows Settings. */
export class SaveAutoSettingCommand {
  constructor(readonly on: boolean) {}
}

@CommandHandler(SaveAutoSettingCommand)
export class SaveAutoSettingHandler implements ICommandHandler<SaveAutoSettingCommand, AutoBoardView> {
  constructor(
    private readonly state: AutoState,
    private readonly replies: AutoReplies,
  ) {}

  execute({ on }: SaveAutoSettingCommand): Promise<AutoBoardView> {
    this.state.saveSetting(on);
    this.replies.considerAll();
    return Promise.resolve(this.replies.view());
  }
}

/** The user sets a card's own Auto switch, or with `null` makes it follow Settings again. */
export class SetCardAutoCommand {
  constructor(
    readonly cardId: CardId,
    readonly auto: boolean | null,
  ) {}
}

@CommandHandler(SetCardAutoCommand)
export class SetCardAutoHandler implements ICommandHandler<SetCardAutoCommand, AutoBoardView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly replies: AutoReplies,
  ) {}

  execute({ cardId, auto }: SetCardAutoCommand): Promise<AutoBoardView> {
    return Promise.resolve(cardId).then((id) => {
      this.cards.save(setCardAuto(this.cards.shown(id), auto, this.cards.context()));
      return this.replies.view();
    });
  }
}

/** The user turns a card's Auto merge on or off. */
export class SetCardAutoMergeCommand {
  constructor(
    readonly cardId: CardId,
    readonly on: boolean,
  ) {}
}

@CommandHandler(SetCardAutoMergeCommand)
export class SetCardAutoMergeHandler implements ICommandHandler<SetCardAutoMergeCommand, AutoBoardView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly replies: AutoReplies,
  ) {}

  execute({ cardId, on }: SetCardAutoMergeCommand): Promise<AutoBoardView> {
    return Promise.resolve(cardId).then((id) => {
      this.cards.save(setCardAutoMerge(this.cards.shown(id), on, this.cards.context()));
      return this.replies.view();
    });
  }
}

/** The user presses Undo on the reply Auto is about to send: the card's stop waits for them. */
export class UndoAutoReplyCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(UndoAutoReplyCommand)
export class UndoAutoReplyHandler implements ICommandHandler<UndoAutoReplyCommand, AutoBoardView> {
  constructor(private readonly replies: AutoReplies) {}

  execute({ cardId }: UndoAutoReplyCommand): Promise<AutoBoardView> {
    return Promise.resolve(cardId).then((id) => {
      this.replies.undo(id);
      return this.replies.view();
    });
  }
}

/** The user sends the reply Auto is about to send without waiting. */
export class SendAutoReplyNowCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(SendAutoReplyNowCommand)
export class SendAutoReplyNowHandler implements ICommandHandler<SendAutoReplyNowCommand, AutoBoardView> {
  constructor(private readonly replies: AutoReplies) {}

  async execute({ cardId }: SendAutoReplyNowCommand): Promise<AutoBoardView> {
    await this.replies.sendNow(cardId);
    return this.replies.view();
  }
}
