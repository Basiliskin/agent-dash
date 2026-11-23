import { Injectable } from '@nestjs/common';
import type { CardId } from '@agent-board/events';
import {
  autoMergeStopped,
  autoOn,
  decideAuto,
  hasOpenPullRequest,
  saveAutoSetting,
  type AutoDecision,
  type AutoFacts,
  type PullRequestFacts,
} from '../../domain/auto.js';
import type { Card } from '../../domain/card.js';
import { pullRequestToMerge } from '../../domain/merge.js';
import { CardAccess } from '../card-access.js';
import { ChainPolicy } from '../chain-policy.js';
import { Publisher } from '../ports.js';
import { AutoSettingStore } from './ports.js';

/** What GitHub last said of each Done card's open pull request: whether it can merge, and its checks. In memory. */
@Injectable()
export class PullRequestStatuses {
  private readonly known = new Map<CardId, PullRequestFacts>();
  /** Why GitHub could not be read about the card's pull request the last time it was asked, until it answers again. */
  private readonly unread = new Map<CardId, string>();

  constructor(private readonly publisher: Publisher) {}

  of(id: CardId): PullRequestFacts | undefined {
    return this.known.get(id);
  }

  /** Why GitHub could not be read about the card's pull request the last time it was asked: the first line of its error. */
  unreadWhy(id: CardId): string | undefined {
    return this.unread.get(id);
  }

  /** The card's branch was just pushed or updated, or a task now resolves its conflicts: GitHub must say again. */
  forget(id: CardId): void {
    this.known.delete(id);
    this.unread.delete(id);
  }

  /**
   * Asks GitHub about each card's pull request. One GitHub cannot answer for stays as it was, unless `forgetOnFailure`
   * (just before a merge, when an old answer must not count); conflicts stay too while GitHub works out again whether
   * it can merge. Why GitHub could not answer is kept until it answers again. A pull request no longer open is
   * forgotten.
   */
  async refresh(cards: readonly Card[], forgetOnFailure = false): Promise<void> {
    await Promise.all(
      cards.map(async (card) => {
        const status = await this.publisher.status(pullRequestToMerge(card)).catch((error: unknown) => {
          this.unread.set(card.id, firstLine(error));
          return undefined;
        });
        if (status === undefined) {
          if (forgetOnFailure) this.known.delete(card.id);
          return;
        }
        this.unread.delete(card.id);
        if (status.state !== 'open') {
          this.known.delete(card.id);
          return;
        }
        const stillConflicts = status.mergeable === 'unknown' && this.known.get(card.id)?.mergeable === 'conflicts';
        this.known.set(card.id, { mergeable: stillConflicts ? 'conflicts' : status.mergeable, checks: status.checks });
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
    private readonly pullRequests: PullRequestStatuses,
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

  /** Why Auto merge turned itself off for the card, when GitHub refused its merge: GitHub's message. */
  mergeStopped(card: Card): string | undefined {
    return autoMergeStopped(card, this.cards.history(card.id));
  }

  decide(card: Card): AutoDecision {
    return decideAuto(card, {
      on: this.on(card),
      history: this.cards.history(card.id),
      overCostLimit: !this.chain.hasCostRoom(card),
      ...optionalFacts(this.pullRequests.of(card.id), this.pullRequests.unreadWhy(card.id)),
    });
  }

  /**
   * The card's pull request was pushed or updated from its base, or a task was added to resolve its conflicts: what
   * GitHub last said of it is out of date, so Auto and Auto merge wait for GitHub to say again.
   */
  forgetPullRequest(id: CardId): void {
    this.pullRequests.forget(id);
  }

  /**
   * Asks GitHub about the card's pull request now, such as just before Auto merge merges it. If GitHub cannot answer,
   * what it said before is forgotten, so Auto merge waits rather than merging on an old answer.
   */
  async refreshPullRequest(id: CardId): Promise<void> {
    const card = this.cards.load(id);
    if (hasOpenPullRequest(card)) await this.pullRequests.refresh([card], true);
  }

  /** Asks GitHub about the pull requests of the Done cards Auto or Auto merge answers for: the cards it asked about. */
  async checkPullRequests(): Promise<Card[]> {
    const watched = this.cards
      .all()
      .filter((card) => hasOpenPullRequest(card) && (this.on(card) || card.autoMerge === true));
    await this.pullRequests.refresh(watched);
    return watched;
  }
}

function optionalFacts(
  pullRequest: PullRequestFacts | undefined,
  unread: string | undefined,
): Pick<AutoFacts, 'pullRequest' | 'pullRequestUnread'> {
  return {
    ...(pullRequest === undefined ? {} : { pullRequest }),
    ...(unread === undefined ? {} : { pullRequestUnread: unread }),
  };
}

/** The first line of an error's message, which is what the card has room for. */
function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim().split('\n', 1).join('');
}
