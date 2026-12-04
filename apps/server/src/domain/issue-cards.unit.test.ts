import { describe, expect, it } from 'vitest';
import { createCard, type Card } from './card.js';
import { backlogCard, context } from './fixtures.test.js';
import {
  followIssue,
  issueCommentText,
  issueCommented,
  issueGoal,
  issueKey,
  DEFAULT_ISSUE_TEMPLATE,
  ISSUE_LABEL,
  issueLeft,
  issuePick,
  needsIssueComment,
} from './issue-cards.js';

const issue = { number: 12, url: 'https://github.com/o/r/issues/12' };

function issueCard(): Card {
  return createCard(
    { title: 'Fix login', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'Fix' }], issue },
    context(),
  ).card;
}

describe('createCard from an issue', () => {
  it('is made by the server and keeps the issue it came from', () => {
    const made = createCard(
      { title: 'Fix login', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'Fix' }], issue },
      context(),
    );
    expect(made.card.issue).toEqual(issue);
    expect(made.events[0]).toMatchObject({ type: 'card.created', actor: { kind: 'server' }, issue });
  });
});

describe('issuePick', () => {
  it('reads general work and the first named chain, ignoring other labels', () => {
    expect(issuePick(['bug', ISSUE_LABEL])).toEqual({ general: false });
    expect(DEFAULT_ISSUE_TEMPLATE).toBe('build');
    expect(issuePick(['agent-board:reviewer', 'agent-board:general', 'agent-board:full', 'agent-board:'])).toEqual({
      chain: 'full',
      general: true,
    });
  });
});

describe('issueGoal', () => {
  it('uses the issue’s text, or its title when the text is empty, and says where it came from', () => {
    expect(issueGoal({ title: 'T', body: '  Steps\n', url: 'u' })).toBe('Steps\n\nFrom GitHub issue u');
    expect(issueGoal({ title: 'T', body: ' ', url: 'u' })).toBe('T\n\nFrom GitHub issue u');
    expect(issueGoal({ title: 'T', body: 'Do it', url: 'u', key: 'SHOP-1' })).toBe('Do it\n\nFrom Jira issue u');
  });
});

describe('issueKey', () => {
  it('tells a GitHub issue by its number and a Jira issue by its key', () => {
    expect([issueKey({ number: 12 }), issueKey({ number: 12, key: 'SHOP-12' })]).toEqual(['#12', 'SHOP-12']);
  });
});

describe('followIssue', () => {
  it('takes the issue’s new title and goal while the card is in Backlog, and nothing otherwise', () => {
    const card = issueCard();
    const change = followIssue(card, { title: 'Fix sign-in', goal: 'G2' }, context());
    expect(change?.card).toMatchObject({ title: 'Fix sign-in', goal: 'G2' });
    expect(change?.events[0]).toMatchObject({ type: 'card.issue_changed', title: 'Fix sign-in', goal: 'G2' });
    expect(followIssue(card, { title: 'Fix login', goal: 'G' }, context())).toBeUndefined();
    expect(followIssue({ ...card, column: 'ready' }, { title: 'X', goal: 'Y' }, context())).toBeUndefined();
  });

  it('refuses a card that was not made from an issue', () => {
    expect(() => followIssue(backlogCard(), { title: 'X', goal: 'Y' }, context())).toThrow(
      'was not made from an issue',
    );
  });
});

describe('issueLeft', () => {
  it('records once that the issue was closed or unlabelled', () => {
    const change = issueLeft(issueCard(), 'closed', context());
    expect(change?.card.issue?.left).toBe('closed');
    expect(change?.events[0]).toMatchObject({ type: 'card.issue_left', reason: 'closed' });
    expect(change && issueLeft(change.card, 'unlabelled', context())).toBeUndefined();
  });
});

describe('issue comment', () => {
  it('is owed by an approved issue card with a pull request, until it is posted', () => {
    const done = { ...issueCard(), column: 'done' as const, pullRequestUrl: 'https://pr/1' };
    expect(needsIssueComment(done)).toBe(true);
    expect(needsIssueComment({ ...done, column: 'needs_review' })).toBe(false);
    expect(needsIssueComment({ ...backlogCard(), column: 'done', pullRequestUrl: 'https://pr/1' })).toBe(false);
    expect(needsIssueComment({ ...issueCard(), column: 'done' })).toBe(false);

    const commented = issueCommented(done, 'https://c/1', context());
    expect(needsIssueComment(commented.card)).toBe(false);
    expect(commented.events[0]).toMatchObject({ type: 'card.issue_commented', commentUrl: 'https://c/1' });
    expect(issueCommentText('https://pr/1')).toContain('https://pr/1');
  });
});
