import { Injectable } from '@nestjs/common';
import type { CardId } from '@agent-board/events';
import { autoOn, decideAuto, hasOpenPullRequest, saveAutoSetting, type AutoDecision } from '../../domain/auto.js';
import type { Card } from '../../domain/card.js';
import { pullRequestToMerge } from '../../domain/merge.js';
import { CardAccess } from '../card-access.js';
import { ChainPolicy } from '../chain-policy.js';
import { Publisher } from '../ports.js';
import { AutoSettingStore } from './ports.js';

/** Which Done cards' pull requests conflict with their base, as GitHub last said. Kept in memory. */
@Injectable()
export class PullRequestConflicts {
  private readonly conflicting = new Set<CardId>();

  constructor(private readonly publisher: Publisher) {}

  has(id: CardId): boolean {
    return this.conflicting.has(id);
  }

  /** The card's branch was just updated from its base, or a task now resolves its conflicts: they are not known now. */
  forget(id: CardId): void {
    this.conflicting.delete(id);
  }

  /** Asks GitHub about each card's pull request. One GitHub cannot answer for, or is still working out, stays as it was. */
  async refresh(cards: readonly Card[]): Promise<void> {
    await Promise.all(
      cards.map(async (card) => {
        const status = await this.publisher.status(pullRequestToMerge(card)).catch(() => undefined);
        if (status === undefined || (status.state === 'open' && status.mergeable === 'unknown')) return;
        if (status.state === 'open' && status.mergeable === 'conflicts') this.conflicting.add(card.id);
        else this.conflicting.delete(card.id);
      }),
    );
  }
}

/** What Auto's decisions are worked out from: the switch in Settings, the card's history and spend, and GitHub. */
@Injectable()
export class AutoState {
  constructor(
    private readonly cards: CardAccess,
    private readonly store: AutoSettingStore,
    private readonly chain: ChainPolicy,
    private readonly conflicts: PullRequestConflicts,
  ) {}

  /** The switch in Settings. */
  setting(): boolean {
    return this.store.on();
  }

  /** The user turns Auto on or off in Settings. */
  saveSetting(on: boolean): void {
    this.store.save(saveAutoSetting(this.store.on(), on, this.cards.context()));
  }

  /** Whether Auto answers this card's stops. */
  on(card: Card): boolean {
    return autoOn(card, this.store.on());
  }

  decide(card: Card): AutoDecision {
    return decideAuto(card, {
      on: this.on(card),
      history: this.cards.history(card.id),
      overCostLimit: !this.chain.hasCostRoom(card),
      conflicts: this.conflicts.has(card.id),
    });
  }

  /**
   * The card's pull request was updated from its base, or a task was added to resolve its conflicts: the conflicts
   * GitHub last reported are gone or being fixed, so Auto waits for GitHub to report them again.
   */
  forgetConflicts(id: CardId): void {
    this.conflicts.forget(id);
  }

  /** Asks GitHub about the pull requests of the Done cards Auto answers for: the cards it asked about. */
  async checkPullRequests(): Promise<Card[]> {
    const watched = this.cards.all().filter((card) => hasOpenPullRequest(card) && this.on(card));
    await this.conflicts.refresh(watched);
    return watched;
  }
}
