import { describe, expect, it } from 'vitest';
import { DomainError } from './card.js';
import { WORKSPACE, backlogCard, context, reviewCard, runningCard } from './fixtures.test.js';
import { approveCard, pullRequestText, rejectCard, reviewedTask, taskToApprove, workedTask } from './review.js';

describe('reviewedTask', () => {
  it('is the last task that ran, with its workspace', () => {
    expect(reviewedTask(reviewCard())).toMatchObject({ status: 'done', ...WORKSPACE });
  });

  it('refuses a card with no finished task', () => {
    expect(() => reviewedTask(runningCard())).toThrow('has no finished task to review');
  });

  it('refuses a finished task without a workspace', () => {
    const card = reviewCard();
    const bare = {
      ...card,
      tasks: card.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status })),
    };
    expect(() => reviewedTask(bare)).toThrow(DomainError);
  });
});

describe('taskToApprove', () => {
  it('is the finished task of a card in Needs review', () => {
    expect(taskToApprove(reviewCard()).branch).toBe('task/t');
  });

  it('refuses a card outside Needs review, and one whose last task failed', () => {
    expect(() => taskToApprove(backlogCard())).toThrow('Cannot approve card');
    expect(() => taskToApprove(reviewCard('no note'))).toThrow('its last task failed');
  });
});

describe('approveCard', () => {
  it('moves the card to Done with the pull request link', () => {
    const { card, events } = approveCard(reviewCard(), { pullRequestUrl: 'https://pr/1' }, context());
    expect(card).toMatchObject({ column: 'done', pullRequestUrl: 'https://pr/1' });
    expect(events).toMatchObject([
      {
        type: 'card.approved',
        actor: { kind: 'user' },
        from: 'needs_review',
        to: 'done',
        pullRequestUrl: 'https://pr/1',
      },
    ]);
  });

  it('moves the card to Done without a link when nothing was published', () => {
    const { card, events } = approveCard(reviewCard(), {}, context());
    expect(card.column).toBe('done');
    expect('pullRequestUrl' in card).toBe(false);
    expect(events[0]).not.toHaveProperty('pullRequestUrl');
  });
});

describe('rejectCard', () => {
  it('sends a finished task back to running in its session, without the old note', () => {
    const before = reviewCard();
    const { card, events } = rejectCard(before, ' Wrong words ', context());
    expect(card.column).toBe('running');
    expect(card.tasks[0]).toEqual({
      id: before.tasks[0]?.id,
      agent: 'builder',
      title: 'Add route',
      status: 'running',
      ...WORKSPACE,
    });
    expect(events).toMatchObject([
      {
        type: 'card.rejected',
        from: 'needs_review',
        to: 'running',
        comment: ' Wrong words ',
        returnedToTaskId: before.tasks[0]?.id,
      },
      { type: 'task.reopened', from: 'done', to: 'running', sessionId: 'session-1', comment: ' Wrong words ' },
    ]);
  });

  it('reopens a failed task too, dropping its failure', () => {
    const { card, events } = rejectCard(reviewCard('no note'), 'Write the note', context());
    expect(card.tasks[0]).not.toHaveProperty('failure');
    expect(events[1]).toMatchObject({ from: 'failed' });
  });

  it('refuses an empty comment and a card outside Needs review', () => {
    expect(() => rejectCard(reviewCard(), '  ', context())).toThrow('needs a comment');
    expect(() => rejectCard(runningCard(), 'x', context())).toThrow('Cannot reject card');
  });
});

describe('pullRequestText', () => {
  it('uses the card title, and the goal followed by the handoff note', () => {
    expect(pullRequestText(reviewCard())).toEqual({
      title: 'Add route',
      body: '## Goal\n\nAdd GET /hello\n\n## Done\n\nAdded the route\n\n## Found\n\nNothing odd\n\n## Left\n\nNothing\n\n## Risks\n\nNone',
    });
  });

  it('uses only the goal when the task has no note', () => {
    const card = reviewCard();
    const noNote = {
      ...card,
      tasks: card.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status, ...WORKSPACE })),
    };
    expect(pullRequestText(noNote).body).toBe('## Goal\n\nAdd GET /hello');
  });
});

describe('workedTask', () => {
  it('is the task with its workspace, and refuses one that never started', () => {
    const task = runningCard().tasks[0];
    expect(task && workedTask(task)).toMatchObject(WORKSPACE);
    const pending = backlogCard().tasks[0];
    expect(() => pending && workedTask(pending)).toThrow(DomainError);
  });
});
