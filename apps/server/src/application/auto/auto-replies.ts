import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { AutoBoardView, AutoView, BoardEvent, CardId, EventId, IsoTimestamp } from '@agent-board/events';
import { AUTO_WAIT_MS, autoReplyFailed, undoAutoReply, type AutoDecision, type AutoReply } from '../../domain/auto.js';
import { DomainError, type Card } from '../../domain/card.js';
import { CardAccess } from '../card-access.js';
import { AutoSender } from './auto-sender.js';
import { AutoState } from './auto-state.js';
import { Timers } from './ports.js';

/** How often Auto asks GitHub whether the pull requests it watches conflict with their base. */
export const PULL_REQUEST_CHECK_MS = 60_000;

/** Events after which a card's pull request no longer conflicts as GitHub last said, or a task is resolving it. */
const UPDATES_FROM_BASE: ReadonlySet<BoardEvent['type']> = new Set([
  'card.branch_updated',
  'card.reopened_for_conflicts',
]);

/** A reply Auto will send when its wait ends, unless the user presses Undo. */
interface Pending {
  readonly stop: EventId;
  readonly reply: AutoReply;
  readonly words: string;
  readonly dueAt: IsoTimestamp;
  readonly cancel: () => void;
}

/**
 * Auto: each time a card changes, works out what Auto does at its stop. A reply waits `AUTO_WAIT_MS` with Undo, on a
 * timer the server owns, so Auto works with no board open; then it goes through the user's own command. The waits
 * live in memory: after a restart every stop is worked out again and its reply waits afresh.
 */
@Injectable()
export class AutoReplies implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly pending = new Map<CardId, Pending>();
  /** Cards Auto is sending a reply to now: their changes are worked out again once it is sent. */
  private readonly sending = new Set<CardId>();
  private stopChecks: (() => void) | undefined;
  /** The server is shutting down: no check of GitHub starts again. */
  private stopped = false;

  constructor(
    private readonly cards: CardAccess,
    private readonly state: AutoState,
    private readonly sender: AutoSender,
    private readonly timers: Timers,
  ) {
    cards.onSaved((change) => {
      if (change.events.some((e) => UPDATES_FROM_BASE.has(e.type))) state.forgetConflicts(change.card.id);
      this.consider(change.card.id);
    });
  }

  onApplicationBootstrap(): void {
    this.considerAll();
    void this.checkPullRequests();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.stopChecks?.();
    for (const waiting of this.pending.values()) waiting.cancel();
    this.pending.clear();
  }

  /** Works out every card again, such as after the switch in Settings changed. */
  considerAll(): void {
    for (const card of this.cards.all()) this.consider(card.id);
  }

  /** Plans the card's reply, keeps the one already waiting if it still fits, or drops it. */
  consider(cardId: CardId): void {
    if (this.sending.has(cardId)) return;
    const decision = this.state.decide(this.cards.load(cardId));
    const waiting = this.pending.get(cardId);
    if (waiting && stillFits(waiting, decision)) return;
    if (waiting) this.drop(cardId, waiting);
    if (decision.kind === 'reply') this.plan(cardId, decision);
  }

  /** The user pressed Undo: the reply is not sent, and the stop waits for them. */
  undo(cardId: CardId): void {
    const waiting = this.waitingOn(cardId);
    this.drop(cardId, waiting);
    this.cards.save(
      undoAutoReply(this.cards.load(cardId), { id: waiting.stop, words: waiting.words }, this.cards.context()),
    );
  }

  /** The user pressed Send now: the reply goes at once. Resolves once it is sent or its failure is recorded. */
  async sendNow(cardId: CardId): Promise<void> {
    this.waitingOn(cardId);
    await this.send(cardId);
  }

  /** The switch in Settings, and what Auto does with every card that is not deleted. */
  view(): AutoBoardView {
    const cards: Record<string, AutoView> = {};
    for (const card of this.cards.all()) {
      if (card.away?.kind !== 'deleted') cards[card.id] = this.cardView(card);
    }
    return { on: this.state.setting(), cards };
  }

  private cardView(card: Card): AutoView {
    const decision = this.state.decide(card);
    const waiting = this.pending.get(card.id);
    return {
      on: this.state.on(card),
      ...(card.auto === undefined ? {} : { own: card.auto }),
      ...(waiting ? { pending: { reply: waiting.words, dueAt: waiting.dueAt } } : {}),
      ...(decision.kind === 'wait' ? { waiting: decision.why } : {}),
      ...(decision.kind === 'hold' ? { held: decision.why } : {}),
    };
  }

  private waitingOn(cardId: CardId): Pending {
    const waiting = this.pending.get(cardId);
    if (!waiting) throw new DomainError(`Auto has no reply waiting on card ${cardId}`);
    return waiting;
  }

  private plan(cardId: CardId, decision: Extract<AutoDecision, { kind: 'reply' }>): void {
    const dueAt = new Date(Date.parse(this.cards.context().at) + AUTO_WAIT_MS).toISOString();
    const cancel = this.timers.after(AUTO_WAIT_MS, () => void this.send(cardId));
    this.pending.set(cardId, { stop: decision.stop, reply: decision.reply, words: decision.words, dueAt, cancel });
  }

  private drop(cardId: CardId, waiting: Pending): void {
    waiting.cancel();
    this.pending.delete(cardId);
  }

  /**
   * Sends the waiting reply if it still answers the stop it was planned for, else works the card out again. A refusal
   * or failure is recorded, and the stop waits for the user. Never rejects.
   */
  private async send(cardId: CardId): Promise<void> {
    const waiting = this.pending.get(cardId);
    if (waiting) this.drop(cardId, waiting);
    const decision = this.state.decide(this.cards.load(cardId));
    if (waiting === undefined || decision.kind !== 'reply' || !stillFits(waiting, decision)) {
      this.consider(cardId);
      return;
    }
    this.sending.add(cardId);
    try {
      await this.sender.send(cardId, decision.reply);
      // An Update from main that found the branch up to date saves no event, so the conflicts are forgotten here.
      if (decision.reply.kind === 'update_from_main') this.state.forgetConflicts(cardId);
    } catch (error) {
      this.recordFailure(cardId, waiting, error);
    } finally {
      this.sending.delete(cardId);
    }
    this.consider(cardId);
  }

  private recordFailure(cardId: CardId, waiting: Pending, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const stop = { id: waiting.stop, words: waiting.words };
    this.cards.save(autoReplyFailed(this.cards.load(cardId), stop, message, this.cards.context()));
  }

  /** Asks GitHub about the pull requests Auto watches, works those cards out again, and asks again in a minute. */
  private async checkPullRequests(): Promise<void> {
    const watched = await this.state.checkPullRequests();
    // A check still asking GitHub when the server stopped neither works cards out nor asks again.
    if (this.stopped) return;
    for (const card of watched) this.consider(card.id);
    this.stopChecks = this.timers.after(PULL_REQUEST_CHECK_MS, () => void this.checkPullRequests());
  }
}

/** The waiting reply still answers the same stop with the same reply. */
function stillFits(waiting: Pending, decision: AutoDecision): boolean {
  if (decision.kind !== 'reply') return false;
  return waiting.stop === decision.stop && JSON.stringify(waiting.reply) === JSON.stringify(decision.reply);
}
