import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import {
  branchUpdated,
  conflictTask,
  pullRequestMerged,
  pullRequestToMerge,
  pullRequestToUpdate,
  reopenForConflicts,
} from './merge.js';
import { WORKSPACE, context, reviewCard } from './fixtures.test.js';

const URL = 'https://github.com/owner/repo/pull/7';
const approved = (): Card => ({ ...reviewCard(), column: 'done', pullRequestUrl: URL });

describe('pullRequestToMerge', () => {
  it('is the pull request a Done card opened', () => {
    expect(pullRequestToMerge(approved())).toEqual({ repoPath: '/repo', pullRequestUrl: URL });
  });

  it('refuses a card not yet Done, one that opened no pull request, and one merged already', () => {
    expect(() => pullRequestToMerge({ ...approved(), column: 'needs_review' })).toThrow('no approved pull request');
    expect(() => pullRequestToMerge({ ...reviewCard(), column: 'done' })).toThrow('no approved pull request');
    const general = { ...approved(), work: { kind: 'general' } } as const;
    expect(() => pullRequestToMerge(general)).toThrow('no approved pull request');
    const deleted: Card = { ...approved(), away: { kind: 'deleted', at: '2026-01-01T00:00:00.000Z' } };
    expect(() => pullRequestToMerge(deleted)).toThrow('no approved pull request');
    expect(() => pullRequestToMerge({ ...approved(), pullRequestMergedAt: '2026-01-01T00:00:00.000Z' })).toThrow(
      'merged already',
    );
  });
});

describe('pullRequestMerged', () => {
  it('marks the card merged and records the event', () => {
    const ctx = context();
    const change = pullRequestMerged(approved(), ctx);
    expect(change.card.pullRequestMergedAt).toBe(ctx.at);
    expect(change.events).toEqual([
      expect.objectContaining({ type: 'card.pull_request_merged', actor: { kind: 'user' }, pullRequestUrl: URL }),
    ]);
    expect(change.events[0]).not.toHaveProperty('rulesCheck');
  });

  it('records the rule check card the merge went to, or why it went to none', () => {
    expect(pullRequestMerged(approved(), context(), { cardId: 'rc' }).events[0]).toMatchObject({
      rulesCheck: { cardId: 'rc' },
    });
    expect(pullRequestMerged(approved(), context(), { skipped: 'It is a prevention card' }).events[0]).toMatchObject({
      rulesCheck: { skipped: 'It is a prevention card' },
    });
  });
});

describe('pullRequestToUpdate', () => {
  it('is the open pull request with the branch approve pushed: the last task’s', () => {
    const card = approved();
    expect(pullRequestToUpdate(card)).toEqual({
      repoPath: '/repo',
      pullRequestUrl: URL,
      branch: card.tasks.at(-1)?.branch,
    });
  });

  it('refuses a card whose pull request is merged already', () => {
    expect(() => pullRequestToUpdate({ ...approved(), pullRequestMergedAt: '2026-01-01T00:00:00.000Z' })).toThrow(
      'merged already',
    );
  });
});

describe('branchUpdated', () => {
  it('records the clean merge without changing the card', () => {
    const card = approved();
    const change = branchUpdated(card, 'main', context());
    expect(change.card).toBe(card);
    expect(change.events).toEqual([
      expect.objectContaining({
        type: 'card.branch_updated',
        actor: { kind: 'user' },
        pullRequestUrl: URL,
        base: 'main',
      }),
    ]);
  });
});

describe('reopenForConflicts', () => {
  it('adds a running task at the end of the chain and moves the card back to Running', () => {
    const card = approved();
    const task = conflictTask('t-fix', 'builder', 'main');
    const change = reopenForConflicts(card, task, WORKSPACE, context());
    expect(change.card.column).toBe('running');
    expect(change.card.tasks.at(-1)).toEqual({ ...task, status: 'running', ...WORKSPACE });
    expect(change.card.tasks).toHaveLength(card.tasks.length + 1);
    expect(change.events).toEqual([
      expect.objectContaining({
        type: 'card.reopened_for_conflicts',
        from: 'done',
        to: 'running',
        base: 'main',
        addedTaskId: 't-fix',
        agent: 'builder',
        title: 'Merge main into the approved work and resolve the conflicts',
      }),
      expect.objectContaining({ type: 'task.started', taskId: 't-fix', branch: WORKSPACE.branch }),
    ]);
  });

  it('brings an archived card back to the Board while it runs again', () => {
    const card: Card = { ...approved(), away: { kind: 'archived', at: '2026-11-13T09:00:00.000Z' } };
    const change = reopenForConflicts(card, conflictTask('t-fix', 'builder', 'main'), WORKSPACE, context());
    expect(change.card.away).toBeUndefined();
  });

  it('refuses a card that is not Done with an open pull request', () => {
    const task = conflictTask('t-fix', 'builder', 'main');
    expect(() => reopenForConflicts(reviewCard(), task, WORKSPACE, context())).toThrow('no approved pull request');
  });
});
