import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { editCard, type CardEdit } from '../domain/edit-card.js';
import { Attachments } from './attachments.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { AgentCatalog, type NewAttachment } from './ports.js';

/**
 * The user saves a card's Edit form: a queued card's title and goal, with any files added to the goal, and the
 * tasks of the card's chain that have not started.
 */
export class EditCardCommand {
  constructor(
    readonly cardId: CardId,
    readonly edit: CardEdit,
    /** Files added to the goal; every task gets them, as it does the ones the card was created with. */
    readonly attachments: readonly NewAttachment[] = [],
  ) {}
}

@CommandHandler(EditCardCommand)
export class EditCardHandler implements ICommandHandler<EditCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly attachments: Attachments,
    private readonly agents: AgentCatalog,
  ) {}

  execute({ cardId, edit, attachments }: EditCardCommand): Promise<CardSummaryView> {
    // A decision, so it never races another decision on the same card.
    return this.cards.decide(cardId, async () => {
      await this.requireAgents(this.cards.shown(cardId), edit);
      if (attachments.length === 0) {
        // Read and saved with no wait between, so a task of a running card that settles meanwhile is never undone.
        return toSummaryView(this.cards.save(editCard(this.cards.shown(cardId), edit, this.cards.context())));
      }
      const edited = editCard(this.cards.shown(cardId), edit, this.cards.context());
      const { change } = await this.attachments.add(edited, attachments);
      return toSummaryView(this.cards.save(change));
    });
  }

  /** Refuses an agent the chain does not have yet that has no folder, before anything is recorded. */
  private async requireAgents(card: Card, edit: CardEdit): Promise<void> {
    const known = new Set(card.tasks.map((t) => t.agent));
    const added = new Set((edit.tasks ?? []).map((t) => t.agent.trim()).filter((agent) => !known.has(agent)));
    await Promise.all([...added].map((agent) => this.agents.profile(agent)));
  }
}
