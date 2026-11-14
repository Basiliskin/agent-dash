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
  work: { kind: 'repo', repoPath: '/r' },
  column: 'needs_review',
  tasks: [pending, done],
};

describe('toSummaryView', () => {
  it('keeps only what the board shows', () => {
    expect(toSummaryView(card)).toEqual({
      id: 'c1',
      title: 'T',
      column: 'needs_review',
      work: 'repo',
      chain: [
        { taskId: 't1', agent: 'builder', status: 'pending' },
        { taskId: 't2', agent: 'builder', status: 'failed', failure: 'session_error' },
      ],
    });
  });
});

describe('toDetailView', () => {
  it('shows tasks without internal fields and only the optional fields they have', () => {
    const line = { id: '1.0', taskId: 't2', at: 'now', kind: 'init', text: 'hi' } as const;
    expect(toDetailView(card, [line])).toEqual({
      id: 'c1',
      title: 'T',
      column: 'needs_review',
      work: 'repo',
      chain: [
        { taskId: 't1', agent: 'builder', status: 'pending' },
        { taskId: 't2', agent: 'builder', status: 'failed', failure: 'session_error' },
      ],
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

describe('toDetailView of a scheduled card', () => {
  it('names the schedule that made it', () => {
    const scheduled = { ...card, schedule: { name: 'weekly', dueAt: 'D' } };
    expect(toDetailView(scheduled, []).schedule).toBe('weekly');
  });

  it('names the webhook whose call made it', () => {
    const called = { ...card, webhook: { name: 'build-failed', calledAt: 'C' } };
    expect(toDetailView(called, []).webhook).toBe('build-failed');
  });

  it('links the issue an issue card came from, without what the server tracks about it', () => {
    const fromIssue = { ...card, issue: { number: 12, url: 'https://gh/12', left: 'closed' as const } };
    expect(toDetailView(fromIssue, []).issue).toEqual({ number: 12, url: 'https://gh/12' });
  });
});

describe('toDetailView of a paused task', () => {
  it('says when the user asked to resume it', () => {
    const paused = { id: 't3', agent: 'builder', title: 'T', status: 'paused', resumeRequestedAt: 'now' } as const;
    expect(toDetailView({ ...card, column: 'running', tasks: [paused] }, []).tasks).toEqual([
      { id: 't3', agent: 'builder', title: 'T', status: 'paused', resumeRequested: true },
    ]);
  });
});

describe('toDetailView with a proposal', () => {
  it('describes each proposed plan edit with its reason', () => {
    const proposal = {
      taskId: 't2',
      agent: 'builder',
      edits: [{ eventId: 'e1', edit: { kind: 'cancel_task', taskId: 't1' }, reason: 'not needed' }],
    } as const;
    expect(toDetailView({ ...card, proposal }, []).proposal).toEqual({
      taskId: 't2',
      agent: 'builder',
      edits: [{ description: 'Cancel task 1 (builder: T)', reason: 'not needed' }],
    });
  });
});

describe('toDetailView with a pull request', () => {
  it('includes the pull request link once the card has one', () => {
    expect(toDetailView({ ...card, pullRequestUrl: 'https://pr/1' }, []).pullRequestUrl).toBe('https://pr/1');
    expect(toDetailView(card, [])).not.toHaveProperty('pullRequestUrl');
  });
});
