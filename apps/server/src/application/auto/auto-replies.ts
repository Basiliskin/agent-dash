import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { AutoBoardView, AutoView, BoardEvent, CardId, EventId, IsoTimestamp } from '@agent-board/events';
import {
  AUTO_WAIT_MS,
  autoReplyFailed,
  undoAutoReply,
  type AutoDecision,
  type AutoReply,
  type AutoStop,
} from '../../domain/auto.js';
import { DomainError, type Card } from '../../domain/card.js';
import { CardAccess } from '../card-access.js';
import { AutoSender } from './auto-sender.js';
import { AutoState } from './auto-state.js';
import { Timers } from './ports.js';

/** How often Auto asks GitHub whether the pull requests it watches conflict with their base. */
export const PULL_REQUEST_CHECK_MS = 60_000;

/**
 * Events after which what GitHub last said of a card's pull request is out of date: it was pushed or is being fixed,
 * or Auto merge was just set, so it must not count down on an answer up to a minute old.
 */
const PULL_REQUEST_CHANGED: ReadonlySet<BoardEvent['type']> = new Set([
  'card.approved',
  'card.branch_updated',
  'card.reopened_for_conflicts',
  'card.auto_merge_set',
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
      if (change.events.some((e) => PULL_REQUEST_CHANGED.has(e.type))) state.forgetPullRequest(change.card.id);
      this.consider(change.card.id);
      if (change.events.some((e) => e.type === 'card.auto_merge_set')) void this.askGitHub(change.card.id);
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
    this.cards.save(undoAutoReply(this.cards.load(cardId), stopOf(waiting), this.cards.context()));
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
      ...(card.autoMerge === true ? { autoMerge: true as const } : {}),
      ...(decision.kind === 'merge_waits' ? { mergeWaits: decision.why } : {}),
      ...optionalStopped(this.state.mergeStopped(card)),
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
   * Sends the waiting reply if it still answers the stop it was planned for, then works the card out again. A merge
   * asks GitHub afresh first, so a check that failed during the wait stops it. A refusal or failure is recorded, and
   * the stop waits for the user. Never rejects.
   */
  private async send(cardId: CardId): Promise<void> {
    const waiting = this.pending.get(cardId);
    if (waiting) this.drop(cardId, waiting);
    this.sending.add(cardId);
    try {
      if (waiting !== undefined) await this.sendStill(cardId, waiting);
    } finally {
      this.sending.delete(cardId);
    }
    this.consider(cardId);
  }

  private async sendStill(cardId: CardId, waiting: Pending): Promise<void> {
    try {
      if (waiting.reply.kind === 'merge') await this.state.refreshPullRequest(cardId);
      const decision = this.state.decide(this.cards.load(cardId));
      if (decision.kind !== 'reply' || !stillFits(waiting, decision)) return;
      await this.sender.send(cardId, decision.reply);
      // An Update from main that found the branch up to date saves no event, so what GitHub said is forgotten here.
      if (decision.reply.kind === 'update_from_main') this.state.forgetPullRequest(cardId);
    } catch (error) {
      this.recordFailure(cardId, waiting, error);
    }
  }

  private recordFailure(cardId: CardId, waiting: Pending, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.cards.save(autoReplyFailed(this.cards.load(cardId), stopOf(waiting), message, this.cards.context()));
  }

  /** Auto merge was just set: asks GitHub about the card's pull request now, rather than at the next check. */
  private async askGitHub(cardId: CardId): Promise<void> {
    await this.state.refreshPullRequest(cardId);
    if (!this.stopped) this.consider(cardId);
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

function optionalStopped(why: string | undefined): { mergeStopped?: string } {
  return why === undefined ? {} : { mergeStopped: why };
}

/** The stop a waiting reply answers, for the event that says it was undone or failed. */
function stopOf(waiting: Pending): AutoStop {
  return { id: waiting.stop, words: waiting.words, merge: waiting.reply.kind === 'merge' };
}

/** The waiting reply still answers the same stop with the same reply. */
function stillFits(waiting: Pending, decision: AutoDecision): boolean {
  if (decision.kind !== 'reply') return false;
  return waiting.stop === decision.stop && JSON.stringify(waiting.reply) === JSON.stringify(decision.reply);
}
