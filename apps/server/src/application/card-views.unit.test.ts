import { describe, expect, it } from 'vitest';
import type { Card } from '../domain/card.js';
import { toDetailView, toSummaryView } from './card-views.js';

const pending = { id: 't1', agent: 'builder', title: 'T', status: 'pending' } as const;
const done = {
  id: 't2',
  agent: 'builder',
  title: 'T',
  status: 'failed',
  sessionId: 's',
  worktreePath: '/wt',
  branch: 'task/t2',
  handoffNote: { done: 'a', found: 'b', left: 'c', risks: 'd' },
  failure: { kind: 'session_error', message: 'x' },
} as const;
const card: Card = {
  id: 'c1',
  title: 'T',
  goal: 'G',
  repoPath: '/r',
  column: 'needs_review',
  tasks: [pending, done],
};

describe('toSummaryView', () => {
  it('keeps only what the board shows', () => {
    expect(toSummaryView(card)).toEqual({ id: 'c1', title: 'T', column: 'needs_review', agent: 'builder' });
    expect(toSummaryView({ ...card, tasks: [] }).agent).toBe('');
  });
});

describe('toDetailView', () => {
  it('shows tasks without internal fields and only the optional fields they have', () => {
    const line = { id: '1.0', taskId: 't2', at: 'now', kind: 'init', text: 'hi' } as const;
    expect(toDetailView(card, [line])).toEqual({
      id: 'c1',
      title: 'T',
      column: 'needs_review',
      agent: 'builder',
      goal: 'G',
      repoPath: '/r',
      tasks: [
        { id: 't1', agent: 'builder', title: 'T', status: 'pending' },
        {
          id: 't2',
          agent: 'builder',
          title: 'T',
          status: 'failed',
          branch: 'task/t2',
          handoffNote: done.handoffNote,
          failure: done.failure,
        },
      ],
      sessionLines: [line],
    });
  });
});

describe('toDetailView with a pull request', () => {
  it('includes the pull request link once the card has one', () => {
    expect(toDetailView({ ...card, pullRequestUrl: 'https://pr/1' }, []).pullRequestUrl).toBe('https://pr/1');
    expect(toDetailView(card, [])).not.toHaveProperty('pullRequestUrl');
  });
});
