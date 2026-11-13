import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardSummaryView } from '@agent-board/events';
import { createCard } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';

/** The one agent a card's chain has until chains arrive (milestone 4). */
export const DEFAULT_AGENT = 'builder';

export class CreateCardCommand {
  constructor(readonly input: { title: string; goal: string; repoPath: string }) {}
}

@CommandHandler(CreateCardCommand)
export class CreateCardHandler implements ICommandHandler<CreateCardCommand, CardSummaryView> {
  constructor(private readonly cards: CardAccess) {}

  execute(command: CreateCardCommand): Promise<CardSummaryView> {
    const change = createCard({ ...command.input, agent: DEFAULT_AGENT }, this.cards.context());
    return Promise.resolve(toSummaryView(this.cards.save(change)));
  }
}
