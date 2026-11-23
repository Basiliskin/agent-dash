/**
 * Auto: with it on, the server sends the reply a person would send at each stop that has an obvious one, after a short
 * wait with Undo. Types only.
 */
import type { EventId, IsoTimestamp } from './base.js';
import type { EventBase, ServerActor, UserActor } from './envelope.js';

/**
 * Set on an event the user's own decision would record (an approval, a send-back, answers, an update from main, a
 * merge) when Auto or Auto merge made that decision for them.
 */
export interface ByAuto {
  auto?: true;
}

/** The user turned Auto on or off in Settings, for every card that follows Settings. */
export interface AutoSettingSaved {
  id: EventId;
  type: 'settings.auto_saved';
  at: IsoTimestamp;
  actor: { kind: 'user' };
  from: boolean;
  to: boolean;
}

/**
 * The user set the card's own Auto switch, or with `on: null` made it follow Settings again. Named `on`, not `auto`,
 * so it is never read as the `auto: true` that marks a decision Auto made.
 */
export interface CardAutoSet extends EventBase<'card.auto_set', UserActor> {
  on: boolean | null;
}

/** The user pressed Undo on Auto's reply before it was sent: that stop waits for them. */
export interface CardAutoUndone extends EventBase<'card.auto_undone', UserActor> {
  /** The event that made the card stop: its `card.review_requested`, or for a pull request its `card.approved`. */
  stopEventId: EventId;
  /** The reply that was not sent, in words. */
  reply: string;
  /** The reply was Auto merge's: Auto merge is off for the card now, until the user turns it on again. */
  merge?: true;
}

/** Auto's reply was refused or failed, such as a push GitHub refused: that stop waits for the user. */
export interface CardAutoFailed extends EventBase<'card.auto_failed', ServerActor> {
  stopEventId: EventId;
  reply: string;
  message: string;
  /** The reply was Auto merge's: Auto merge is off for the card now, until the user turns it on again. */
  merge?: true;
}

/**
 * The user turned the card's Auto merge on or off: with it on, the server merges the card's pull request once GitHub
 * says it can merge and every check passed, after the same five-second wait with Undo as Auto's replies.
 */
export interface CardAutoMergeSet extends EventBase<'card.auto_merge_set', UserActor> {
  on: boolean;
}

export type AutoEvent = CardAutoSet | CardAutoUndone | CardAutoFailed | CardAutoMergeSet;

/** What Auto does with a card now, for the board. */
export interface AutoView {
  /** Whether Auto answers this card's stops. */
  on: boolean;
  /** The card's own switch, when the user set one; absent when the card follows Settings. */
  own?: boolean;
  /** The reply Auto will send at `dueAt` unless the user presses Undo. */
  pending?: { reply: string; dueAt: IsoTimestamp };
  /** Auto will reply once something is ready, such as the send-back draft. */
  waiting?: string;
  /** Why Auto leaves this stop to the user. */
  held?: string;
  /** Auto merge is on: the card merges its own pull request once GitHub can and every check passed. */
  autoMerge?: true;
  /** While Auto merge is on and the pull request is not merged: what it waits for, such as a check still running. */
  mergeWaits?: string;
  /** Auto merge turned itself off because GitHub refused its merge, and the pull request is still open: GitHub's words. */
  mergeStopped?: string;
}

/** `GET /auto`: the switch in Settings, and what Auto does with each card that is not deleted, by card id. */
export interface AutoBoardView {
  on: boolean;
  cards: Record<string, AutoView>;
}
