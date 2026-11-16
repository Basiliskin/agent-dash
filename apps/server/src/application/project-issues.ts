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
import type { Project } from '../domain/project.js';
import { CardAccess } from './card-access.js';
import { madeCards } from './made-cards.js';
import { NewCards } from './new-cards.js';
import { IssueTracker, NotOnGitHubError, type TrackedIssue } from './ports.js';

/** Why a labelled issue whose card the user deleted makes no card: each issue makes one. */
export const CARD_DELETED = 'card deleted';

const UNTRUSTED =
  'The agent-board label was not added by an account with write access to the repo, so it makes no card';

type IssueCard = Card & { readonly issue: CardIssue };

/** What every project's issue sync works with. */
@Injectable()
export class IssueSources {
  constructor(
    readonly tracker: IssueTracker,
    readonly newCards: NewCards,
    readonly cards: CardAccess,
  ) {}
}

/**
 * One project's GitHub Issues, kept in step with its issue cards: posts the comments approved cards are owed, reads
 * the labelled issues when due, makes cards for new ones, lets Backlog cards follow their issue, and records an issue
 * that was closed or lost its label. An issue whose card was deleted makes no other and is not followed. A project
 * whose repo is not on GitHub has nothing to sync.
 */
export class ProjectIssues {
  private repo: string | undefined;
  private error: string | undefined;
  private lastSyncAt: string | undefined;
  private onGitHub = false;
  /** Issues the last sync made no card from, by number. */
  private skipped = new Map<number, IssueProblemView>();
  /** Comments that failed, by issue number, until one is posted. */
  private readonly commentFailures = new Map<number, IssueProblemView>();
  /** Issues found to be labelled by a writer; the answer cannot change back, so it is asked once. */
  private readonly trusted = new Set<number>();

  constructor(
    private readonly sources: IssueSources,
    private project: Project,
  ) {}

  /**
   * Comments, then reads the issues if `everyMs` has passed since the last read. An archived project, or one whose
   * sync is off, only comments.
   */
  async tick(project: Project, everyMs: number): Promise<void> {
    this.project = project;
    try {
      this.repo = await this.sources.tracker.repo(project.folder);
      this.onGitHub = true;
      await this.postComments();
      const at = this.sources.cards.context().at;
      const due = this.lastSyncAt === undefined || Date.parse(at) - Date.parse(this.lastSyncAt) >= everyMs;
      if (!project.archived && project.issues.on && due) {
        await this.sync();
        this.lastSyncAt = at;
      }
      this.error = undefined;
    } catch (error) {
      this.onGitHub = !(error instanceof NotOnGitHubError);
      this.error = this.onGitHub ? (error as Error).message : undefined;
    }
  }

  /** How the sync stands, for an active project on GitHub, or one whose repo could not be read. */
  view(project: Project, everyMinutes: number): IssueSyncView | undefined {
    this.project = project;
    if (!this.onGitHub || this.project.archived) return undefined;
    return {
      project: this.project.name,
      projectId: this.project.id,
      on: this.project.issues.on,
      chain: this.project.issues.chain,
      ...(this.repo === undefined ? {} : { repo: this.repo }),
      ...(this.error === undefined ? {} : { error: this.error }),
      ...(this.lastSyncAt === undefined ? {} : { lastSyncAt: this.lastSyncAt }),
      everyMinutes,
      problems: [...this.skipped.values(), ...this.commentFailures.values()].sort((a, b) => a.number - b.number),
      cards: madeCards(this.issueCards(), (id) => this.sources.cards.history(id)),
    };
  }

  private issueCards(): IssueCard[] {
    return this.sources.cards
      .all()
      .filter((card): card is IssueCard => card.issue !== undefined && card.projectId === this.project.id);
  }

  private async sync(): Promise<void> {
    const issues = await this.sources.tracker.labelled(this.project.folder);
    const byNumber = new Map(this.issueCards().map((card) => [card.issue.number, card]));
    const skipped = new Map<number, IssueProblemView>();
    for (const issue of issues) {
      const card = byNumber.get(issue.number);
      if (card?.away?.kind === 'deleted') {
        skipped.set(issue.number, { ...link(issue), problem: CARD_DELETED });
        continue;
      }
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
    const { cards } = this.sources;
    const change = followIssue(card, { title: issue.title, goal: issueGoal(issue) }, cards.context());
    if (change) cards.save(change);
  }

  /** Makes the issue's card in this project, or says why it makes none. */
  private async make(issue: TrackedIssue): Promise<string | undefined> {
    if (!(await this.isTrusted(issue.number))) return UNTRUSTED;
    const { newCards, cards } = this.sources;
    const pick = issuePick(issue.labels);
    try {
      const chain = await newCards.chainFor(pick.chain ?? this.project.issues.chain);
      const work = pick.general
        ? { kind: 'general' as const }
        : { kind: 'repo' as const, repoPath: this.project.folder };
      const change = await newCards.change(
        { title: issue.title, goal: issueGoal(issue), work, projectId: this.project.id, ...chain },
        { issue: { number: issue.number, url: issue.url } },
      );
      cards.save(change);
      return undefined;
    } catch (error) {
      return (error as Error).message;
    }
  }

  private async isTrusted(issue: number): Promise<boolean> {
    const { tracker } = this.sources;
    if (!this.trusted.has(issue) && (await tracker.labelledByWriter(this.project.folder, issue))) {
      this.trusted.add(issue);
    }
    return this.trusted.has(issue);
  }

  /** An issue card not yet Done nor deleted whose issue is no longer listed: closed, or its label was taken off. */
  private async recordLeft(listed: ReadonlySet<number>): Promise<void> {
    const { tracker, cards } = this.sources;
    const gone = this.issueCards().filter(
      (card) =>
        card.column !== 'done' &&
        card.away?.kind !== 'deleted' &&
        card.issue.left === undefined &&
        !listed.has(card.issue.number),
    );
    for (const card of gone) {
      const state = await tracker.state(this.project.folder, card.issue.number);
      const reason = !state.open ? 'closed' : state.labels.includes(ISSUE_LABEL) ? undefined : 'unlabelled';
      const change = reason && issueLeft(card, reason, cards.context());
      if (change) cards.save(change);
    }
  }

  private async postComments(): Promise<void> {
    const { tracker, cards } = this.sources;
    for (const card of this.issueCards().filter(needsIssueComment)) {
      const { number } = card.issue;
      try {
        const url = await tracker.comment(this.project.folder, number, issueCommentText(card.pullRequestUrl));
        cards.save(issueCommented(cards.load(card.id), url, cards.context()));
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
