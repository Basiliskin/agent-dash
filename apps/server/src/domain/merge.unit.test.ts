import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { pullRequestMerged, pullRequestToMerge } from './merge.js';
import { context, reviewCard } from './fixtures.test.js';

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
  });
});
