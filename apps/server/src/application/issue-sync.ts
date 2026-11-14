import { Injectable } from '@nestjs/common';
import type { IssueProblemView, IssueSyncView } from '@agent-board/events';
import type { Card, CardIssue } from '../domain/card.js';
import {
  followIssue,
  ISSUE_LABEL,
  issueCommentText,
  issueCommented,
  issueGoal,
  issueLeft,
  issuePick,
  needsIssueComment,
} from '../domain/issue-cards.js';
import { CardAccess } from './card-access.js';
import { madeCards } from './made-cards.js';
import { NewCards } from './new-cards.js';
import { IssueTracker, type TrackedIssue } from './ports.js';

/** The chain an issue card takes when no `agent-board:<name>` label picks one. */
export const DEFAULT_ISSUE_TEMPLATE = 'build';

/** How often issues are read, in minutes (0 turns the sync off), and the repo issue cards work on. */
export class IssueSyncSettings {
  constructor(
    readonly everyMinutes: number,
    readonly repoPath: string,
  ) {}
}

const MINUTE_MS = 60_000;
const UNTRUSTED =
  'The agent-board label was not added by an account with write access to the repo, so it makes no card';

type IssueCard = Card & { readonly issue: CardIssue };

/**
 * Keeps issue cards in step with GitHub Issues on the board's repo. Every minute it posts the comments approved cards
 * are owed; every few minutes it reads the labelled issues, makes cards for new ones, lets Backlog cards follow their
 * issue, and records an issue that was closed or lost its label.
 */
@Injectable()
export class IssueSync {
  private repo: string | undefined;
  private error: string | undefined;
  private lastSyncAt: string | undefined;
  /** Issues the last sync made no card from, by number. */
  private skipped = new Map<number, IssueProblemView>();
  /** Comments that failed, by issue number, until one is posted. */
  private readonly commentFailures = new Map<number, IssueProblemView>();
  /** Issues found to be labelled by a writer; the answer cannot change back, so it is asked once. */
  private readonly trusted = new Set<number>();
  /** A tick still going when the next comes; the next waits for it instead of making the same card twice. */
  private current: Promise<void> | undefined;

  constructor(
    private readonly tracker: IssueTracker,
    private readonly newCards: NewCards,
    private readonly cards: CardAccess,
    private readonly settings: IssueSyncSettings,
  ) {}

  view(): IssueSyncView {
    return {
      ...(this.repo === undefined ? {} : { repo: this.repo }),
      ...(this.error === undefined ? {} : { error: this.error }),
      ...(this.lastSyncAt === undefined ? {} : { lastSyncAt: this.lastSyncAt }),
      everyMinutes: Math.max(0, this.settings.everyMinutes),
      problems: [...this.skipped.values(), ...this.commentFailures.values()].sort((a, b) => a.number - b.number),
      cards: madeCards(
        this.cards.all().filter((c) => c.issue !== undefined),
        (id) => this.cards.history(id),
      ),
    };
  }

  tick(): Promise<void> {
    this.current ??= this.runTick().finally(() => {
      this.current = undefined;
    });
    return this.current;
  }

  private async runTick(): Promise<void> {
    if (this.settings.everyMinutes <= 0) {
      this.error = 'Issue sync is off: AGENT_BOARD_ISSUE_SYNC_MINUTES is 0';
      return;
    }
    try {
      this.repo = await this.tracker.repo();
      await this.postComments();
      const at = this.cards.context().at;
      if (this.lastSyncAt === undefined || Date.parse(at) - Date.parse(this.lastSyncAt) >= this.everyMs()) {
        await this.sync();
        this.lastSyncAt = at;
      }
      this.error = undefined;
    } catch (error) {
      this.error = (error as Error).message;
    }
  }

  private everyMs(): number {
    return this.settings.everyMinutes * MINUTE_MS;
  }

  private issueCards(): IssueCard[] {
    return this.cards.all().filter((card): card is IssueCard => card.issue !== undefined);
  }

  private async sync(): Promise<void> {
    const issues = await this.tracker.labelled();
    const byNumber = new Map(this.issueCards().map((card) => [card.issue.number, card]));
    const skipped = new Map<number, IssueProblemView>();
    for (const issue of issues) {
      const card = byNumber.get(issue.number);
      if (card) {
        this.follow(card, issue);
        continue;
      }
      const problem = await this.make(issue);
      if (problem !== undefined) skipped.set(issue.number, { ...link(issue), problem });
    }
    this.skipped = skipped;
    await this.recordLeft(new Set(issues.map((issue) => issue.number)));
  }

  private follow(card: IssueCard, issue: TrackedIssue): void {
    const change = followIssue(card, { title: issue.title, goal: issueGoal(issue) }, this.cards.context());
    if (change) this.cards.save(change);
  }

  /** Makes the issue's card, or says why it makes none. */
  private async make(issue: TrackedIssue): Promise<string | undefined> {
    if (!(await this.isTrusted(issue.number))) return UNTRUSTED;
    const pick = issuePick(issue.labels);
    try {
      const chain =
        pick.chain === undefined ? { template: DEFAULT_ISSUE_TEMPLATE } : await this.newCards.chainFor(pick.chain);
      const work = pick.general
        ? { kind: 'general' as const }
        : { kind: 'repo' as const, repoPath: this.settings.repoPath };
      const change = await this.newCards.change(
        { title: issue.title, goal: issueGoal(issue), work, ...chain },
        { issue: { number: issue.number, url: issue.url } },
      );
      this.cards.save(change);
      return undefined;
    } catch (error) {
      return (error as Error).message;
    }
  }

  private async isTrusted(issue: number): Promise<boolean> {
    if (!this.trusted.has(issue) && (await this.tracker.labelledByWriter(issue))) this.trusted.add(issue);
    return this.trusted.has(issue);
  }

  /** An issue card not yet Done whose issue is no longer listed: closed, or its label was taken off. */
  private async recordLeft(listed: ReadonlySet<number>): Promise<void> {
    const gone = this.issueCards().filter(
      (card) => card.column !== 'done' && card.issue.left === undefined && !listed.has(card.issue.number),
    );
    for (const card of gone) {
      const state = await this.tracker.state(card.issue.number);
      const reason = !state.open ? 'closed' : state.labels.includes(ISSUE_LABEL) ? undefined : 'unlabelled';
      const change = reason && issueLeft(card, reason, this.cards.context());
      if (change) this.cards.save(change);
    }
  }

  private async postComments(): Promise<void> {
    for (const card of this.issueCards().filter(needsIssueComment)) {
      const { number } = card.issue;
      try {
        const url = await this.tracker.comment(number, issueCommentText(card.pullRequestUrl));
        this.cards.save(issueCommented(this.cards.load(card.id), url, this.cards.context()));
        this.commentFailures.delete(number);
      } catch (error) {
        const problem = `Could not comment on the issue: ${(error as Error).message}`;
        this.commentFailures.set(number, { number, title: card.title, url: card.issue.url, problem });
      }
    }
  }
}

function link(issue: TrackedIssue): Omit<IssueProblemView, 'problem'> {
  return { number: issue.number, title: issue.title, url: issue.url };
}
