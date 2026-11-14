import { describe, expect, it } from 'vitest';
import { finishTask } from './chain.js';
import { RULES, WORKSPACE, context, reviewCard, runningCard, generalRunningCard } from './fixtures.test.js';
import { interruptTask, resumeTask } from './recovery.js';

describe('interruptTask', () => {
  it('marks a running task interrupted the first time, keeping the card Running', () => {
    const { card, events } = interruptTask(runningCard(), context());
    expect(card.column).toBe('running');
    expect(card.tasks[0]?.status).toBe('interrupted');
    expect(events).toMatchObject([
      { type: 'task.interrupted', from: 'running', to: 'interrupted', sessionId: 'session-1' },
    ]);
  });

  it('fails a task that was already resumed once and sends the card to review', () => {
    const resumed = resumeTask(interruptTask(runningCard(), context()).card, context()).card;
    const { card, events } = interruptTask(resumed, context());
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'resume_failed' } });
    expect(events).toMatchObject([
      { type: 'task.failed', reason: { kind: 'resume_failed' } },
      { type: 'card.review_requested', reason: { kind: 'resume_failed' } },
    ]);
  });

  it('records an empty session id for a running task that has none', () => {
    const card = runningCard();
    const noSession = {
      ...card,
      tasks: card.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status })),
    };
    expect(interruptTask(noSession, context()).events[0]).toMatchObject({ sessionId: '' });
  });

  it('refuses a card without a running task', () => {
    expect(() => interruptTask(reviewCard(), context())).toThrow('has no running task');
  });
});

describe('resumeTask', () => {
  it('runs the interrupted task again in the same session, marked as resumed', () => {
    const { card, events, task } = resumeTask(interruptTask(runningCard(), context()).card, context());
    expect(task).toMatchObject({ status: 'running', resumed: true, ...WORKSPACE });
    expect(card.tasks[0]).toEqual(task);
    expect(events).toMatchObject([
      { type: 'task.resumed', from: 'interrupted', to: 'running', sessionId: 'session-1' },
    ]);
  });

  it('resumes a general task in the card’s folder, with no branch', () => {
    const { task } = resumeTask(interruptTask(generalRunningCard(), context()).card, context());
    expect(task).toMatchObject({ status: 'running', worktreePath: '/work/c' });
    expect(task).not.toHaveProperty('branch');
  });

  it('refuses a card without an interrupted task', () => {
    expect(() => resumeTask(runningCard(), context())).toThrow('has no interrupted task to resume');
  });

  it('makes a later failure of the resumed task a failed resume', () => {
    const resumed = resumeTask(interruptTask(runningCard(), context()).card, context()).card;
    const reason = { kind: 'session_error', message: 'boom' } as const;
    const { events } = finishTask(resumed, { kind: 'failed', reason }, context(), RULES);
    expect(events[1]).toMatchObject({ reason: { kind: 'resume_failed' } });
  });
});
