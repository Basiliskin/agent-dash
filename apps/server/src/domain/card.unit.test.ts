import { describe, expect, it } from 'vitest';
import type { Card, EventContext, Workspace } from './card.js';
import {
  DomainError,
  SERVER,
  USER,
  createCard,
  failed,
  finishTask,
  moveCardToReady,
  nextTask,
  replaceTask,
  requireColumn,
  reviewRequested,
  runningTask,
  startCard,
} from './card.js';

const HANDOFF = '## Done\nAdded the route\n## Found\nNothing odd\n## Left\nNothing\n## Risks\nNone';
const WORKSPACE: Workspace = { sessionId: 'session-1', worktreePath: '/tmp/wt/t', branch: 'task/t' };

function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}` };
}

function newCard(): Card {
  return createCard(
    { title: 'Add health route', goal: 'Add GET /health', repoPath: '/repo', agent: 'builder' },
    context(),
  ).card;
}

function runningCard(): Card {
  const ready = moveCardToReady(newCard(), context()).card;
  return startCard(ready, WORKSPACE, context()).card;
}

describe('createCard', () => {
  it('puts a new card in Backlog with one pending task for the agent', () => {
    const { card, events } = createCard(
      { title: 'Add health route', goal: 'Add GET /health', repoPath: '/repo', agent: 'builder' },
      context(),
    );
    expect(card).toEqual({
      id: 'id-1',
      title: 'Add health route',
      goal: 'Add GET /health',
      repoPath: '/repo',
      column: 'backlog',
      tasks: [{ id: 'id-2', agent: 'builder', title: 'Add health route', status: 'pending' }],
    });
    expect(events).toEqual([
      {
        id: 'id-3',
        type: 'card.created',
        at: '2026-11-13T10:00:00.000Z',
        cardId: 'id-1',
        actor: { kind: 'user' },
        title: 'Add health route',
        goal: 'Add GET /health',
        repoPath: '/repo',
        tasks: [{ taskId: 'id-2', agent: 'builder', title: 'Add health route' }],
      },
    ]);
  });
});

describe('moveCardToReady', () => {
  it('moves a Backlog card to Ready and records who did it', () => {
    const ctx = context();
    const { card, events } = moveCardToReady(newCard(), ctx);
    expect(card).toMatchObject({ column: 'ready', readyAt: ctx.at });
    expect(events).toMatchObject([
      { type: 'card.moved_to_ready', actor: { kind: 'user' }, from: 'backlog', to: 'ready' },
    ]);
  });

  it('refuses a card that is not in Backlog', () => {
    expect(() => moveCardToReady(runningCard(), context())).toThrow(DomainError);
    expect(() => moveCardToReady(runningCard(), context())).toThrow('it is in running, not backlog');
  });
});

describe('nextTask', () => {
  it('returns the first pending task', () => {
    expect(nextTask(newCard()).status).toBe('pending');
  });

  it('refuses a card without pending tasks', () => {
    expect(() => nextTask(runningCard())).toThrow('has no pending task');
  });
});

describe('startCard', () => {
  it('moves the card to Running and starts its first task in the workspace', () => {
    const ready = moveCardToReady(newCard(), context()).card;
    const { card, events } = startCard(ready, WORKSPACE, context());
    expect(card.column).toBe('running');
    expect(card.tasks[0]).toMatchObject({ status: 'running', ...WORKSPACE });
    expect(events).toMatchObject([
      { type: 'card.started', from: 'ready', to: 'running', firstTaskId: 'id-2' },
      { type: 'task.started', taskId: 'id-2', agent: 'builder', from: 'pending', to: 'running', ...WORKSPACE },
    ]);
  });

  it('refuses a card that is not Ready', () => {
    expect(() => startCard(newCard(), WORKSPACE, context())).toThrow('Cannot start card');
  });
});

describe('finishTask', () => {
  it('marks the task done with its handoff note and sends the card to review', () => {
    const { card, events } = finishTask(runningCard(), { kind: 'succeeded', resultText: HANDOFF }, context());
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'done', handoffNote: { done: 'Added the route', risks: 'None' } });
    expect(events).toMatchObject([
      { type: 'task.finished', from: 'running', to: 'done' },
      { type: 'card.review_requested', reason: { kind: 'chain_finished', lastTaskId: 'id-2' } },
    ]);
  });

  it('fails the task when the handoff note is incomplete', () => {
    const { card, events } = finishTask(runningCard(), { kind: 'succeeded', resultText: '## Done\nx' }, context());
    expect(card.tasks[0]).toMatchObject({
      status: 'failed',
      failure: { kind: 'handoff_note_incomplete', missing: ['found', 'left', 'risks'] },
    });
    expect(events).toMatchObject([
      { type: 'task.failed', to: 'failed' },
      { type: 'card.review_requested', reason: { kind: 'task_failed', taskId: 'id-2' } },
    ]);
  });

  it('fails the task with the given reason when the session failed', () => {
    const reason = { kind: 'session_error', message: 'boom', exitCode: 1 } as const;
    const { card } = finishTask(runningCard(), { kind: 'failed', reason }, context());
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'failed', failure: reason });
  });

  it('refuses a card that is not Running', () => {
    expect(() => finishTask(newCard(), { kind: 'succeeded', resultText: HANDOFF }, context())).toThrow(
      'Cannot finish a task of card',
    );
  });

  it('refuses a Running card without a running task', () => {
    const card: Card = { ...runningCard(), tasks: [] };
    expect(() => finishTask(card, { kind: 'succeeded', resultText: HANDOFF }, context())).toThrow(
      'has no running task',
    );
  });

  it('leaves the card’s other tasks untouched', () => {
    const base = runningCard();
    const other = { id: 'other', agent: 'reviewer', title: 'Review', status: 'pending' } as const;
    const { card } = finishTask(
      { ...base, tasks: [...base.tasks, other] },
      { kind: 'succeeded', resultText: HANDOFF },
      context(),
    );
    expect(card.tasks[1]).toEqual(other);
  });
});

describe('shared rules', () => {
  it('names the actors, finds the running task and builds the review event', () => {
    expect([SERVER, USER]).toEqual([{ kind: 'server' }, { kind: 'user' }]);
    expect(runningTask(runningCard()).status).toBe('running');
    expect(reviewRequested('c', { kind: 'task_failed', taskId: 't' }, context())).toMatchObject({
      type: 'card.review_requested',
      from: 'running',
      to: 'needs_review',
    });
    const task = runningTask(runningCard());
    expect(failed(task, { kind: 'session_error', message: 'x' }).task.status).toBe('failed');
    expect(replaceTask([task], { ...task, title: 'new' })[0]?.title).toBe('new');
    expect(() => {
      requireColumn(newCard(), 'done', 'test');
    }).toThrow('Cannot test card');
  });
});
