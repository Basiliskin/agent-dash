import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '@agent-board/events';
import type { Card, Task } from './card.js';
import {
  activeTask,
  bumpTask,
  continuePausedTask,
  killTask,
  pauseTask,
  requestResume,
  resumeQueue,
  currentRunMs,
  holdForSlot,
  neverStarted,
} from './control.js';
import { BUILD, backlogCard, context, laterContext, reviewCard, runningCard } from './fixtures.test.js';

const paused = (card = runningCard(BUILD)): Card => pauseTask(card, 60_000, context()).card;
const waiting = (card = paused()): Card => requestResume(card, laterContext()).card;
const firstTask = (card: Card): Task => card.tasks[0] ?? { id: 'none', agent: 'none', title: '', status: 'pending' };

describe('pauseTask', () => {
  it('pauses the running task, adding this run to the time it already ran', () => {
    const { card, events } = pauseTask(runningCard(BUILD), 60_000, laterContext());
    expect(card.column).toBe('running');
    expect(card.tasks.map((t) => t.status)).toEqual(['paused', 'pending']);
    expect(card.tasks[0]?.ranMs).toBe(60_000);
    expect(events).toMatchObject([
      {
        type: 'task.paused',
        from: 'running',
        to: 'paused',
        actor: { kind: 'user' },
        sessionId: 'session-1',
        ranMs: 60_000,
      },
    ]);
    const again = continuePausedTask(waiting(card), context()).card;
    expect(pauseTask(again, -5, context()).card.tasks[0]?.ranMs).toBe(60_000);
    expect(pauseTask(again, 30_000, context()).card.tasks[0]?.ranMs).toBe(90_000);
  });

  it('refuses a card that is not Running or has no running task', () => {
    expect(() => pauseTask(backlogCard(), 0, context())).toThrow('it is in backlog, not running');
    expect(() => pauseTask(paused(), 0, context())).toThrow('no task is running');
  });
});

describe('bumpTask', () => {
  it('pauses the running task for another card’s conflict task, queued to resume first', () => {
    const { card, events } = bumpTask(runningCard(BUILD), 60_000, 'merging', laterContext());
    expect(card.tasks[0]).toMatchObject({
      status: 'paused',
      ranMs: 60_000,
      resumeRequestedAt: laterContext().at,
      bumped: true,
    });
    expect(events).toMatchObject([
      {
        ...{ type: 'task.bumped', from: 'running', to: 'paused', actor: { kind: 'server' } },
        ...{ sessionId: 'session-1', ranMs: 60_000, byCardId: 'merging' },
      },
    ]);
    const asked = { ...waiting(), id: 'asked' };
    expect(resumeQueue([asked, { ...card, id: 'bumped' }]).map((c) => c.id)).toEqual(['bumped', 'asked']);
    const resumed = continuePausedTask(card, context()).card.tasks[0];
    expect(resumed?.status).toBe('running');
    expect(resumed).not.toHaveProperty('bumped');
    expect(bumpTask(runningCard(BUILD), -5, 'merging', context()).card.tasks[0]?.ranMs).toBe(0);
  });

  it('puts a held conflict task ahead of bumped tasks', () => {
    const bumped = { ...bumpTask(runningCard(BUILD), 0, 'merging', context()).card, id: 'bumped' };
    const conflict = runningCard([{ agent: 'builder', title: 'Merge' }]);
    const held = holdForSlot(
      { card: { ...conflict, tasks: conflict.tasks.map((t) => ({ ...t, updatesFrom: 'main' })) }, events: [] },
      { kind: 'launch' },
      laterContext(),
    ).card;
    expect(resumeQueue([bumped, { ...held, id: 'merging' }]).map((c) => c.id)).toEqual(['merging', 'bumped']);
  });
});

describe('holdForSlot', () => {
  it('pauses the restarted task in the same change, queued to resume and keeping how it starts', () => {
    const restart = { card: runningCard(BUILD), events: [] };
    const { card, events } = holdForSlot(restart, { kind: 'resume', prompt: 'Answer: yes' }, laterContext());
    expect(card.tasks[0]).toMatchObject({
      status: 'paused',
      resumeRequestedAt: laterContext().at,
      heldStart: { kind: 'resume', prompt: 'Answer: yes' },
    });
    expect(events).toMatchObject([
      { type: 'task.held', from: 'running', to: 'paused', actor: { kind: 'server' }, sessionId: 'session-1' },
    ]);
    expect(resumeQueue([card])).toEqual([card]);

    const resumed = continuePausedTask(card, context());
    expect(resumed.task).not.toHaveProperty('heldStart');
    expect(resumed.events).toMatchObject([{ type: 'task.resumed', held: 'resume' }]);
    const killed = firstTask(killTask(card, context()).card);
    expect(killed).not.toHaveProperty('heldStart');
    expect(killed.failure).toEqual({ kind: 'stopped_by_user' });
    expect(neverStarted(killed)).toBe(false);
  });

  it('marks a held task that never launched as never started when killed, so it can start fresh', () => {
    const held = holdForSlot({ card: runningCard(BUILD), events: [] }, { kind: 'launch' }, laterContext()).card;
    expect(continuePausedTask(held, context()).events).toMatchObject([{ type: 'task.resumed', held: 'launch' }]);
    const killed = firstTask(killTask(held, context()).card);
    expect(killed).toMatchObject({ status: 'failed', failure: { kind: 'stopped_by_user', beforeStart: true } });
    expect(neverStarted(killed)).toBe(true);
    expect(neverStarted(firstTask(killTask(runningCard(BUILD), context()).card))).toBe(false);
  });

  it('refuses a change with no running task', () => {
    expect(() => holdForSlot({ card: paused(), events: [] }, { kind: 'launch' }, context())).toThrow('no running task');
  });
});

describe('requestResume and continuePausedTask', () => {
  it('queues the paused task, then resumes it in its own session', () => {
    const asked = requestResume(paused(), laterContext());
    expect(asked.card.tasks[0]).toMatchObject({ status: 'paused', resumeRequestedAt: laterContext().at });
    expect(asked.events).toMatchObject([{ type: 'task.resume_requested', from: 'paused', to: 'paused' }]);

    const { card, task, events } = continuePausedTask(asked.card, context());
    expect(task).toMatchObject({ status: 'running', sessionId: 'session-1', ranMs: 60_000 });
    expect(card.tasks[0]).not.toHaveProperty('resumeRequestedAt');
    expect(events).toMatchObject([{ type: 'task.resumed', from: 'paused', to: 'running', actor: { kind: 'server' } }]);
    expect(events[0]).not.toHaveProperty('held');
  });

  it('refuses to ask twice, to resume a task that is not paused, or to continue one nobody asked for', () => {
    expect(() => requestResume(waiting(), context())).toThrow('already waiting to resume');
    expect(() => requestResume(runningCard(), context())).toThrow('no task is paused');
    expect(() => continuePausedTask(paused(), context())).toThrow('was not asked to resume');
  });
});

describe('killTask', () => {
  it('fails a running task as stopped by the user and sends the card to review', () => {
    const { card, events } = killTask(runningCard(BUILD), laterContext());
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'stopped_by_user' } });
    expect(events).toMatchObject([
      { type: 'task.killed', from: 'running', to: 'failed', actor: { kind: 'user' } },
      { type: 'card.review_requested', reason: { kind: 'task_failed', taskId: card.tasks[0]?.id } },
    ]);
  });

  it('kills a paused task too, taking it out of the resume queue', () => {
    const { card, events } = killTask(waiting(), laterContext());
    expect(card.tasks[0]).not.toHaveProperty('resumeRequestedAt');
    expect(events[0]).toMatchObject({ from: 'paused' });
  });

  it('refuses a card without a running or paused task', () => {
    expect(() => killTask(reviewCard(), context())).toThrow('it is in needs_review, not running');
    expect(() => killTask({ ...runningCard(), tasks: [] }, context())).toThrow('no task is running or paused');
  });
});

describe('activeTask, resumeQueue and currentRunMs', () => {
  it('finds the running or paused task and the cards waiting to resume', () => {
    expect(activeTask(paused())?.status).toBe('paused');
    expect(activeTask(backlogCard())).toBeUndefined();
    const first = { ...waiting(), id: 'first' };
    const later = { ...requestResume(paused(), { ...context(), at: '2030-01-01T00:00:00.000Z' }).card, id: 'later' };
    expect(resumeQueue([later, paused(), backlogCard(), first]).map((c) => c.id)).toEqual(['first', 'later']);
  });

  it('measures the task’s current run from its last start, resume or reopening', () => {
    const at = (type: string, minute: string, taskId = 't'): BoardEvent =>
      ({ type, at: `2026-11-13T10:0${minute}:00.000Z`, taskId }) as unknown as BoardEvent;
    const now = '2026-11-13T10:05:00.000Z';
    const events = [
      at('task.started', '1'),
      at('task.paused', '2'),
      at('task.resumed', '3'),
      at('task.started', '4', 'other'),
    ];
    expect(currentRunMs(events, 't', now)).toBe(120_000);
    expect(currentRunMs([at('card.started', '1')], 't', now)).toBe(0);
  });
});
