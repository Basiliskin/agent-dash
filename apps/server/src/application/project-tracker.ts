import type { IssueLink, JiraProject } from '@agent-board/events';
import type { Project } from '../domain/project.js';
import { IssueTracker, JiraTracker, type TrackedIssue } from './ports.js';

/** Why a labelled GitHub issue makes no card: only someone who may push to the repo can ask for work. */
const UNTRUSTED_GITHUB =
  'The agent-board label was not added by an account with write access to the repo, so it makes no card';

/** Why a labelled Jira issue makes no card: only the account whose token the board uses can ask for work. */
const UNTRUSTED_JIRA =
  'The agent-board label was not added by the account whose token the board uses, so it makes no card';

/**
 * One project's issue tracker, the same shape for GitHub Issues and Jira: read the labelled issues, check one's state
 * and who labelled it, and comment on it.
 */
export interface ProjectTracker {
  /** The Jira project followed; absent for GitHub Issues. */
  readonly jira?: JiraProject;
  /** Why a labelled issue makes no card when `trusted` says no. */
  readonly untrusted: string;
  /** "owner/name", or "SHOP on acme.atlassian.net"; rejects with NotOnGitHubError for a repo not on GitHub. */
  name(): Promise<string>;
  labelled(): Promise<TrackedIssue[]>;
  state(issue: IssueLink): Promise<{ open: boolean; labels: string[] }>;
  /** Whether the label was added by someone whose label counts. */
  trusted(issue: IssueLink): Promise<boolean>;
  comment(issue: IssueLink, body: string): Promise<string>;
}

/** The tracker a project follows: the Jira project it picked, or else its repo's GitHub Issues. */
export function projectTracker(github: IssueTracker, jira: JiraTracker, project: Project): ProjectTracker {
  const picked = project.issues.jira;
  return picked ? jiraTracker(jira, picked) : githubTracker(github, project.folder);
}

function githubTracker(tracker: IssueTracker, folder: string): ProjectTracker {
  return {
    untrusted: UNTRUSTED_GITHUB,
    name: () => tracker.repo(folder),
    labelled: () => tracker.labelled(folder),
    state: (issue) => tracker.state(folder, issue.number),
    trusted: (issue) => tracker.labelledByWriter(folder, issue.number),
    comment: (issue, body) => tracker.comment(folder, issue.number, body),
  };
}

function jiraTracker(tracker: JiraTracker, jira: JiraProject): ProjectTracker {
  const key = (issue: IssueLink): string => issue.key ?? `${jira.key}-${String(issue.number)}`;
  return {
    jira,
    untrusted: UNTRUSTED_JIRA,
    name: () => tracker.describe(jira),
    labelled: () => tracker.labelled(jira),
    state: (issue) => tracker.state(jira, key(issue)),
    trusted: (issue) => tracker.labelledByMe(jira, key(issue)),
    comment: (issue, body) => tracker.comment(jira, key(issue), body),
  };
}
