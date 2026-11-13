import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardSummaryView } from '@agent-board/events';
import { createCard } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { AgentCatalog } from './ports.js';

/** The agent a card gets when the user picks none. */
export const DEFAULT_AGENT = 'builder';

export class CreateCardCommand {
  constructor(readonly input: { title: string; goal: string; repoPath: string; agent?: string }) {}
}

/** Creates a card in Backlog with one task for the chosen agent (chains arrive in milestone 4). */
@CommandHandler(CreateCardCommand)
export class CreateCardHandler implements ICommandHandler<CreateCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly agents: AgentCatalog,
  ) {}

  async execute(command: CreateCardCommand): Promise<CardSummaryView> {
    const agent = command.input.agent ?? DEFAULT_AGENT;
    // Refuses an agent that has no folder, before anything is recorded.
    await this.agents.profile(agent);
    const change = createCard({ ...command.input, agent }, this.cards.context());
    return toSummaryView(this.cards.save(change));
  }
}
