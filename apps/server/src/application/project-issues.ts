import { Injectable } from '@nestjs/common';
import type { IssueProblemView, IssueSyncView } from '@agent-board/events';
import type { Card, CardIssue, Change } from '../domain/card.js';
import { waitInBacklog } from '../domain/ready-at-once.js';
import {
  followIssue,
  ISSUE_LABEL,
  issueCommentText,
  issueCommented,
  issueGoal,
  issueKey,
  issueLeft,
  issuePick,
  needsIssueComment,
} from '../domain/issue-cards.js';
import type { Project } from '../domain/project.js';
import { CardAccess } from './card-access.js';
import { madeCards } from './made-cards.js';
import { NewCards } from './new-cards.js';
import { IssueTracker, JiraTracker, NotOnGitHubError, type TrackedIssue } from './ports.js';
import { projectTracker, type ProjectTracker } from './project-tracker.js';

/** Why a labelled issue whose card the user deleted makes no card: each issue makes one. */
export const CARD_DELETED = 'card deleted';

type IssueCard = Card & { readonly issue: CardIssue };

/** What every project's issue sync works with. */
@Injectable()
export class IssueSources {
  constructor(
    readonly tracker: IssueTracker,
    readonly jira: JiraTracker,
    readonly newCards: NewCards,
    readonly cards: CardAccess,
  ) {}
}

/**
 * One project's issues, kept in step with its issue cards: posts the comments approved cards are owed, reads the
 * labelled issues when due, makes cards for new ones, lets Backlog cards follow their issue, and records an issue that
 * was closed or lost its label. The issues are its repo's GitHub Issues, or the Jira project it picked instead; only
 * the cards made from the tracker it follows now are kept in step. An issue whose card was deleted makes no other and
 * is not followed. A project following GitHub whose repo is not on GitHub has nothing to sync.
 */
export class ProjectIssues {
  private repo: string | undefined;
  private error: string | undefined;
  private lastSyncAt: string | undefined;
  private tracked = false;
  /** The tracker the last tick read, so a project that picks another reads it at once and forgets the old one's. */
  private readFrom: string | undefined;
  /** The last read found the repo not on GitHub, so the project follows no tracker unless it picks Jira. */
  private offGitHub = false;
  /** Issues the last sync made no card from, by key. */
  private skipped = new Map<string, IssueProblemView>();
  /** Comments that failed, by issue key, until one is posted. */
  private readonly commentFailures = new Map<string, IssueProblemView>();
  /** Issues found to be labelled by someone whose label counts; the answer cannot change back, so it is asked once. */
  private readonly trusted = new Set<string>();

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
    if (this.readFrom !== trackerOf(project)) this.forget();
    this.readFrom = trackerOf(project);
    try {
      this.repo = await this.tracker().name();
      this.tracked = true;
      this.offGitHub = false;
      await this.postComments();
      const at = this.sources.cards.context().at;
      const due = this.lastSyncAt === undefined || Date.parse(at) - Date.parse(this.lastSyncAt) >= everyMs;
      if (!project.archived && project.issues.on && due) {
        await this.sync();
        this.lastSyncAt = at;
      }
      this.error = undefined;
    } catch (error) {
      this.offGitHub = error instanceof NotOnGitHubError;
      this.tracked = !this.offGitHub;
      this.error = this.tracked ? (error as Error).message : undefined;
    }
  }

  /** Drops what the old tracker's reads found: its name, its error, when it was read, and its issues' problems. */
  private forget(): void {
    this.repo = undefined;
    this.error = undefined;
    this.lastSyncAt = undefined;
    this.skipped = new Map();
    this.commentFailures.clear();
  }

  private tracker(): ProjectTracker {
    return projectTracker(this.sources.tracker, this.sources.jira, this.project);
  }

  /**
   * How the sync stands for an active project: with its tracker, or why that could not be read, or marked as following
   * none, so a project whose repo is not on GitHub can still pick a Jira project.
   */
  view(project: Project, everyMinutes: number): IssueSyncView | undefined {
    this.project = project;
    const untracked = this.offGitHub && !project.issues.jira;
    if (this.project.archived || !(this.tracked || untracked || project.issues.jira)) return undefined;
    return {
      ...(untracked ? { untracked: true as const } : {}),
      project: this.project.name,
      projectId: this.project.id,
      on: this.project.issues.on,
      chain: this.project.issues.chain,
      ...(this.project.issues.jira ? { jira: this.project.issues.jira } : {}),
      ...this.lastRead(),
      everyMinutes,
      problems: this.readFrom === trackerOf(this.project) ? this.problems() : [],
      cards: madeCards(this.issueCards(), (id) => this.sources.cards.history(id)),
    };
  }

  private problems(): IssueProblemView[] {
    return [...this.skipped.values(), ...this.commentFailures.values()].sort(byKey);
  }

  /** What the last read of the tracker followed now found: its name, why it failed, and when it read issues. */
  private lastRead(): Pick<IssueSyncView, 'repo' | 'error' | 'lastSyncAt'> {
    if (this.readFrom !== trackerOf(this.project)) return {};
    return {
      ...(this.repo === undefined ? {} : { repo: this.repo }),
      ...(this.error === undefined ? {} : { error: this.error }),
      ...(this.lastSyncAt === undefined ? {} : { lastSyncAt: this.lastSyncAt }),
    };
  }

  /** The project's cards made from the tracker it follows now: Jira issues carry a key, GitHub issues none. */
  private issueCards(): IssueCard[] {
    const jira = this.project.issues.jira !== undefined;
    return this.sources.cards
      .all()
      .filter(
        (card): card is IssueCard =>
          card.issue !== undefined && card.projectId === this.project.id && (card.issue.key !== undefined) === jira,
      );
  }

  private async sync(): Promise<void> {
    const issues = await this.tracker().labelled();
    const byKey = new Map(this.issueCards().map((card) => [issueKey(card.issue), card]));
    const skipped = new Map<string, IssueProblemView>();
    for (const issue of issues) {
      const card = byKey.get(issueKey(issue));
      if (card?.away?.kind === 'deleted') {
        skipped.set(issueKey(issue), { ...link(issue), problem: CARD_DELETED });
        continue;
      }
      if (card) {
        this.follow(card, issue);
        continue;
      }
      const problem = await this.make(issue);
      if (problem !== undefined) skipped.set(issueKey(issue), { ...link(issue), problem });
    }
    this.skipped = skipped;
    await this.recordLeft(new Set(issues.map(issueKey)));
  }

  private follow(card: IssueCard, issue: TrackedIssue): void {
    const { cards } = this.sources;
    const change = followIssue(card, { title: issue.title, goal: issueGoal(issue) }, cards.context());
    if (change) cards.save(change);
  }

  /** Makes the issue's card in this project, or says why it makes none. */
  private async make(issue: TrackedIssue): Promise<string | undefined> {
    const tracker = this.tracker();
    if (!(await this.isTrusted(tracker, issue))) return tracker.untrusted;
    const { newCards, cards } = this.sources;
    const pick = issuePick(issue.labels);
    try {
      const chain = await newCards.chainFor(pick.chain ?? this.project.issues.chain);
      const work = pick.general
        ? { kind: 'general' as const }
        : { kind: 'repo' as const, repoPath: this.project.folder };
      const change = await newCards.change(
        { title: issue.title, goal: issueGoal(issue), work, projectId: this.project.id, ...chain },
        { issue: { number: issue.number, url: issue.url, ...(issue.key === undefined ? {} : { key: issue.key }) } },
      );
      cards.save(await this.held(tracker, issue, change));
      return undefined;
    } catch (error) {
      return (error as Error).message;
    }
  }

  /**
   * The card, marked to wait in Backlog when its project starts issue cards at once but someone the board does not
   * trust wrote the issue's text: an agent would run it before anyone who may push read it. A check that fails holds
   * it too.
   */
  private async held(tracker: ProjectTracker, issue: TrackedIssue, change: Change): Promise<Change> {
    if (!this.sources.cards.startsAtOnce(change.card, 'issue')) return change;
    const trusted = await tracker.textTrusted(issue).catch(() => false);
    return trusted ? change : waitInBacklog(change, tracker.untrustedText);
  }

  private async isTrusted(tracker: ProjectTracker, issue: TrackedIssue): Promise<boolean> {
    const key = issueKey(issue);
    if (!this.trusted.has(key) && (await tracker.trusted(issue))) this.trusted.add(key);
    return this.trusted.has(key);
  }

  /** An issue card not yet Done nor deleted whose issue is no longer listed: closed, or its label was taken off. */
  private async recordLeft(listed: ReadonlySet<string>): Promise<void> {
    const { cards } = this.sources;
    const tracker = this.tracker();
    const gone = this.issueCards().filter(
      (card) =>
        card.column !== 'done' &&
        card.away?.kind !== 'deleted' &&
        card.issue.left === undefined &&
        !listed.has(issueKey(card.issue)),
    );
    for (const card of gone) {
      const state = await tracker.state(card.issue);
      const reason = !state.open ? 'closed' : state.labels.includes(ISSUE_LABEL) ? undefined : 'unlabelled';
      const change = reason && issueLeft(card, reason, cards.context());
      if (change) cards.save(change);
    }
  }

  private async postComments(): Promise<void> {
    const { cards } = this.sources;
    const tracker = this.tracker();
    for (const card of this.issueCards().filter(needsIssueComment)) {
      const key = issueKey(card.issue);
      try {
        const url = await tracker.comment(card.issue, issueCommentText(card.pullRequestUrl));
        cards.save(issueCommented(cards.load(card.id), url, cards.context()));
        this.commentFailures.delete(key);
      } catch (error) {
        const problem = `Could not comment on the issue: ${(error as Error).message}`;
        this.commentFailures.set(key, { ...link({ ...card.issue, title: card.title }), problem });
      }
    }
  }
}

function link(issue: { number: number; key?: string; title: string; url: string }): Omit<IssueProblemView, 'problem'> {
  return {
    number: issue.number,
    ...(issue.key === undefined ? {} : { key: issue.key }),
    title: issue.title,
    url: issue.url,
  };
}

/** By key, counting the numbers in it as numbers, so #2 comes before #10. */
function byKey(a: IssueProblemView, b: IssueProblemView): number {
  return issueKey(a).localeCompare(issueKey(b), 'en', { numeric: true });
}

/** Which tracker a project follows, as a string to compare. */
function trackerOf(project: Project): string {
  const { jira } = project.issues;
  return jira ? `jira:${jira.site}/${jira.key}` : 'github';
}
