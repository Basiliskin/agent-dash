import { describe, expect, it } from 'vitest';
import type { BoardEvent, TaskReopened } from '@agent-board/events';
import type { Card, Task } from './card.js';
import { BUILD, asked, finished, finishedChain, reviewCard, runningCard } from './fixtures.test.js';
import {
  COSTLY_RUN_USD,
  SEND_BACKS_BEFORE_FRESH,
  freshSessionReason,
  lastHandoffNote,
  unstartedFresh,
} from './send-back-session.js';

function first(card: Card): Task {
  const task = card.tasks[0];
  if (!task) throw new Error('no task');
  return task;
}

function reopened(task: Task, sessionId: string, fresh?: 'later_work'): TaskReopened {
  return {
    id: `e-${sessionId}`,
    type: 'task.reopened',
    at: '2026-11-13T10:00:00.000Z',
    cardId: 'c',
    actor: { kind: 'user' },
    taskId: task.id,
    agent: task.agent,
    from: 'done',
    to: 'running',
    sessionId,
    comment: 'Again',
    ...(fresh === undefined ? {} : { fresh }),
  };
}

describe('freshSessionReason', () => {
  it('starts fresh when other tasks ran after the task, such as a reviewer with findings', () => {
    const card = finishedChain();
    expect(freshSessionReason(card, first(card), { history: [] })).toBe('later_work');
    const reviewerFailed = finished(asked(finished(runningCard(BUILD))), 'no note');
    expect(reviewerFailed.tasks[1]?.status).toBe('failed');
    expect(freshSessionReason(reviewerFailed, first(reviewerFailed), { history: [] })).toBe('later_work');
  });

  it('resumes a task that was the last to run, on a cheap session sent back little', () => {
    const card = reviewCard();
    expect(freshSessionReason(card, first(card), { history: [], lastRunCostUsd: 1 })).toBeUndefined();
    expect(freshSessionReason(card, first(card), { history: [] })).toBeUndefined();
  });

  it('starts fresh once its session was sent back often, counting only send-backs into that session', () => {
    const card = reviewCard();
    const task = first(card);
    const into = Array.from({ length: SEND_BACKS_BEFORE_FRESH - 1 }, () => reopened(task, 'session-1'));
    const others = [reopened(task, 'older'), reopened(task, 'session-1', 'later_work')];
    expect(freshSessionReason(card, task, { history: [...into, ...others] })).toBeUndefined();
    const often = [...into, reopened(task, 'session-1')];
    expect(freshSessionReason(card, task, { history: often })).toBe('sent_back_often');
  });

  it('starts fresh when the last run cost the threshold or more', () => {
    const card = reviewCard();
    expect(freshSessionReason(card, first(card), { history: [], lastRunCostUsd: COSTLY_RUN_USD })).toBe('costly_run');
  });

  it('resumes a task that failed, whose context is where it stopped', () => {
    const card = reviewCard('no note');
    expect(first(card).status).toBe('failed');
    expect(freshSessionReason(card, first(card), { history: [], lastRunCostUsd: 50 })).toBeUndefined();
  });
});

describe('unstartedFresh', () => {
  const card = reviewCard('no note');
  const task = { ...first(card), sessionId: 'fresh-1' };
  const sentFresh = reopened(task, 'fresh-1', 'later_work');

  it('finds the fresh send-back whose session never printed a line', () => {
    expect(unstartedFresh([sentFresh], [], task)).toBe(sentFresh);
    expect(unstartedFresh([sentFresh], [{ taskId: 'other', at: '2026-11-13T11:00:00.000Z', kind: 'init' }], task)).toBe(
      sentFresh,
    );
    expect(freshSessionReason(card, task, { history: [], unstarted: sentFresh })).toBe('later_work');
  });

  it('finds it still when only the runner wrote, such as a spawn error, and not claude', () => {
    const spawnError = { taskId: task.id, at: '2026-11-13T11:00:00.000Z', kind: 'other' };
    expect(unstartedFresh([sentFresh], [spawnError], task)).toBe(sentFresh);
  });

  it('finds none once the session printed, or when the session came from no fresh send-back', () => {
    expect(unstartedFresh([sentFresh], [{ taskId: task.id, at: sentFresh.at, kind: 'init' }], task)).toBeUndefined();
    expect(unstartedFresh([reopened(task, 'fresh-1')], [], task)).toBeUndefined();
    expect(unstartedFresh([reopened(task, 'older', 'later_work')], [], task)).toBeUndefined();
  });
});

describe('lastHandoffNote', () => {
  it('is the note the task last finished with, from its history', () => {
    const note = { done: 'A', found: 'B', left: 'C', risks: 'D' };
    const finishedEvent: BoardEvent = {
      id: 'f',
      type: 'task.finished',
      at: '2026-11-13T10:00:00.000Z',
      cardId: 'c',
      actor: { kind: 'server' },
      taskId: 't',
      agent: 'builder',
      from: 'running',
      to: 'done',
      handoffNote: note,
    };
    expect(lastHandoffNote([finishedEvent], 't')).toEqual(note);
    expect(lastHandoffNote([finishedEvent], 'other')).toBeUndefined();
  });
});
