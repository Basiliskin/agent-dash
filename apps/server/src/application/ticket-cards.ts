import { Injectable } from '@nestjs/common';
import type { BoardEvent } from '@agent-board/events';
import type { Card, Change, EventContext } from '../domain/card.js';
import { makeTicketCards, ticketSpec, unblockedCards, type NewChain } from '../domain/ticket-cards.js';
import { Attachments } from './attachments.js';
import { CardAccess } from './card-access.js';
import { ChainPicker } from './new-cards.js';
import { TaskScheduler } from './task-scheduler.js';

/** The file each ticket card gets: the handoff notes of the card it was made from. */
export const SPEC_FILE = 'spec.md';

/** The events after which a card may have cleared the ticket cards it blocked. */
const CLEARING: ReadonlySet<BoardEvent['type']> = new Set([
  'card.approved',
  'card.pull_request_merged',
  'card.stopped_at_checkpoint',
  'card.discarded',
]);

/**
 * Ticket cards: made when the user approves a card whose last task proposed them, and moved to Ready by the server
 * once nothing blocks them. Every save is watched, so a blocker clears however it reached Done or was merged.
 */
@Injectable()
export class TicketCards {
  constructor(
    private readonly cards: CardAccess,
    private readonly picker: ChainPicker,
    private readonly attachments: Attachments,
    private readonly scheduler: TaskScheduler,
  ) {
    cards.onSaved((change) => {
      this.saved(change);
    });
  }

  /**
   * The chain of each card the card's last task proposed, from its template, with the project's review steps; none when
   * it proposed none.
   */
  chains(card: Card): Promise<NewChain[]> {
    const proposed = card.cardsProposal?.cards ?? [];
    return Promise.all(
      proposed.map(async (p) =>
        this.picker.reviewed(await this.picker.tasks(p.title, { template: p.template, agent: undefined }), card),
      ),
    );
  }

  /** The proposed cards, each with the card's handoff notes attached as its spec, not yet saved. */
  make(card: Card, chains: readonly NewChain[], ctx: EventContext): Promise<Change[]> {
    const bytes = new TextEncoder().encode(ticketSpec(card));
    const spec = { number: 1, name: SPEC_FILE, mediaType: 'text/markdown', bytes };
    return Promise.all(
      makeTicketCards(card, chains, ctx).map(async (made) => (await this.attachments.add(made, [spec])).change),
    );
  }

  /**
   * After a save: a card that may have cleared its ticket cards moves those it was the last blocker of to Ready, each
   * its own change; and a ticket card that reached Ready starts at once when a slot is free, not at the next minute.
   */
  private saved(change: Change): void {
    if (change.events.some((e) => CLEARING.has(e.type))) {
      const unblocked = unblockedCards(change.card, this.cards.all(), this.cards.context());
      if (unblocked.length > 0) this.cards.saveAll(unblocked);
    }
    const ready = change.events.some((e) => e.type === 'card.moved_to_ready');
    if (ready && change.card.ticket !== undefined) this.scheduler.fill();
  }
}
