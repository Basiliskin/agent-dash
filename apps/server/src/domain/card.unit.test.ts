import { describe, expect, it } from 'vitest';
import type { Card, EventContext, Workspace } from './card.js';
import {
  DomainError,
  SERVER,
  USER,
  createCard,
  failed,
  failureReason,
  taskStarted,
  withoutProposal,
  moveCardToReady,
  nextTask,
  replaceTask,
  repoPathOf,
  requireColumn,
  reviewRequested,
  runningTask,
  startCard,
} from './card.js';

const WORKSPACE: Workspace = { sessionId: 'session-1', worktreePath: '/tmp/wt/t', branch: 'task/t' };

function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}` };
}

function newCard(): Card {
  return createCard(
    {
      title: 'Add health route',
      goal: 'Add GET /health',
      work: { kind: 'repo', repoPath: '/repo' },
      tasks: [{ agent: 'builder', title: 'Add health route' }],
    },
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
      {
        title: 'Add health route',
        goal: 'Add GET /health',
        work: { kind: 'repo', repoPath: '/repo' },
        tasks: [{ agent: 'builder', title: 'Add health route' }],
      },
      context(),
    );
    expect(card).toEqual({
      id: 'id-1',
      title: 'Add health route',
      goal: 'Add GET /health',
      work: { kind: 'repo', repoPath: '/repo' },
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

  it('creates one pending task per chain step, in order, and records the template', () => {
    const { card, events } = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/repo' },
        template: 'build',
        tasks: [
          { agent: 'builder', title: 'Build' },
          { agent: 'reviewer', title: 'Review' },
        ],
      },
      context(),
    );
    expect(card.tasks.map((t) => [t.agent, t.status])).toEqual([
      ['builder', 'pending'],
      ['reviewer', 'pending'],
    ]);
    expect(events[0]).toMatchObject({ template: 'build', tasks: [{ agent: 'builder' }, { agent: 'reviewer' }] });
  });

  it('marks a checkpoint step on its task and in the event', () => {
    const { card, events } = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/repo' },
        tasks: [
          { agent: 'builder', title: 'Prototype', checkpoint: 'fresh' },
          { agent: 'builder', title: 'Build' },
        ],
      },
      context(),
    );
    expect(card.tasks.map((t) => t.checkpoint)).toEqual(['fresh', undefined]);
    expect(events[0]).toMatchObject({ tasks: [{ checkpoint: 'fresh' }, { title: 'Build' }] });
  });

  it('refuses a card without tasks', () => {
    expect(() =>
      createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [] }, context()),
    ).toThrow('at least one task');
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

describe('createCard for general work', () => {
  it('records no repo on the card or its event', () => {
    const { card, events } = createCard(
      { title: 'T', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'planner', title: 'Plan' }] },
      context(),
    );
    expect(card.work).toEqual({ kind: 'general' });
    expect(events[0]).not.toHaveProperty('repoPath');
  });
});

describe('repoPathOf', () => {
  it('gives repo work its repository and refuses general work', () => {
    expect(repoPathOf(newCard())).toBe('/repo');
    const general: Card = { ...newCard(), id: 'c1', work: { kind: 'general' } };
    expect(() => repoPathOf(general)).toThrow('Card c1 is general work and has no repo');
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
    expect(failureReason(task)).toEqual({ kind: 'task_failed', taskId: task.id });
    expect(failureReason({ ...task, resumed: true })).toEqual({ kind: 'resume_failed', taskId: task.id });
    expect(taskStarted('c', task, WORKSPACE, context())).toMatchObject({ type: 'task.started', ...WORKSPACE });
    const proposal = { taskId: task.id, agent: 'builder', edits: [] };
    expect(withoutProposal({ ...newCard(), proposal })).toEqual(newCard());
  });
});
