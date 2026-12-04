import { SERVER, type Card, type CardIssue, type Change, type EventContext } from './card.js';

/** The label that makes an issue a card. `agent-board:<name>` beside it picks the chain or general work. */
export const ISSUE_LABEL = 'agent-board';

/** The chain an issue card takes when neither a label nor its project picks one. */
export const DEFAULT_ISSUE_TEMPLATE = 'build';
const PICK_PREFIX = `${ISSUE_LABEL}:`;
const GENERAL_PICK = 'general';

/** What a labelled issue's card takes from its other `agent-board:` labels. */
export interface IssuePick {
  /** A template or agent name; absent when no label names one. */
  readonly chain?: string;
  readonly general: boolean;
}

/** Reads `agent-board:general` and the first other `agent-board:<name>` label, in name order. */
export function issuePick(labels: readonly string[]): IssuePick {
  const names = labels
    .filter((label) => label.startsWith(PICK_PREFIX))
    .map((label) => label.slice(PICK_PREFIX.length))
    .sort();
  const chain = names.find((name) => name !== GENERAL_PICK && name !== '');
  return { ...(chain === undefined ? {} : { chain }), general: names.includes(GENERAL_PICK) };
}

/** The card's goal: the issue's text, or its title when it has none, and where it came from. */
export function issueGoal(issue: { title: string; body: string; url: string; key?: string }): string {
  const text = issue.body.trim() === '' ? issue.title : issue.body.trim();
  const from = issue.key === undefined ? 'GitHub issue' : 'Jira issue';
  return `${text}\n\nFrom ${from} ${issue.url}`;
}

/** What tells an issue apart within its project: a Jira issue's key, or "#" and a GitHub issue's number. */
export function issueKey(issue: { number: number; key?: string }): string {
  return issue.key ?? `#${String(issue.number)}`;
}

function issueOf(card: Card): CardIssue {
  if (!card.issue) throw new Error(`Card ${card.id} was not made from an issue`);
  return card.issue;
}

/** While the card is in Backlog, its title and goal follow the issue; nothing changes once it has left Backlog. */
export function followIssue(card: Card, next: { title: string; goal: string }, ctx: EventContext): Change | undefined {
  issueOf(card);
  if (card.column !== 'backlog' || (card.title === next.title && card.goal === next.goal)) return undefined;
  return {
    card: { ...card, title: next.title, goal: next.goal },
    events: [{ id: ctx.nextId(), type: 'card.issue_changed', at: ctx.at, cardId: card.id, actor: SERVER, ...next }],
  };
}

/** The issue was closed or lost its label: recorded once, and the card stays where it is. */
export function issueLeft(card: Card, reason: 'closed' | 'unlabelled', ctx: EventContext): Change | undefined {
  const issue = issueOf(card);
  if (issue.left) return undefined;
  return {
    card: { ...card, issue: { ...issue, left: reason } },
    events: [{ id: ctx.nextId(), type: 'card.issue_left', at: ctx.at, cardId: card.id, actor: SERVER, reason }],
  };
}

/** An approved issue card with a pull request whose issue has not had its comment yet. */
export function needsIssueComment(card: Card): card is Card & { pullRequestUrl: string; issue: CardIssue } {
  return (
    card.column === 'done' &&
    card.pullRequestUrl !== undefined &&
    card.issue !== undefined &&
    card.issue.commentUrl === undefined
  );
}

export function issueCommented(card: Card, commentUrl: string, ctx: EventContext): Change {
  const issue = issueOf(card);
  return {
    card: { ...card, issue: { ...issue, commentUrl } },
    events: [
      { id: ctx.nextId(), type: 'card.issue_commented', at: ctx.at, cardId: card.id, actor: SERVER, commentUrl },
    ],
  };
}

/** The comment posted on the issue when its card is approved. */
export function issueCommentText(pullRequestUrl: string): string {
  return `The Agent Board opened a draft pull request for this issue: ${pullRequestUrl}`;
}
