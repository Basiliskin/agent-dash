import { describe, expect, it } from 'vitest';
import type { CardSummaryView, TaskStatus } from '@agent-board/events';
import { canMoveToReady, chainLine, groupCardsByColumn, waitingNote, workMark } from './board';

describe('groupCardsByColumn', () => {
  it('puts each card in its column, keeping order, with every column present', () => {
    const a: CardSummaryView = { id: 'a', title: 'A', column: 'backlog', work: 'repo', chain: [] };
    const b: CardSummaryView = { id: 'b', title: 'B', column: 'running', work: 'repo', chain: [] };
    const c: CardSummaryView = { id: 'c', title: 'C', column: 'backlog', work: 'repo', chain: [] };
    expect(groupCardsByColumn([a, b, c])).toEqual({
      backlog: [a, c],
      ready: [],
      running: [b],
      needs_review: [],
      done: [],
    });
  });
});

describe('waitingNote', () => {
  it('tells a card in Ready that it waits for a slot, and says nothing for other columns', () => {
    expect(waitingNote({ id: 'a', title: 'A', column: 'ready', work: 'repo', chain: [] })).toBe(
      'Waiting for a free slot',
    );
    expect(waitingNote({ id: 'a', title: 'A', column: 'running', work: 'repo', chain: [] })).toBeUndefined();
  });
});

describe('workMark', () => {
  it('marks general work and leaves repo work plain; general work cannot move to Ready yet', () => {
    const general: CardSummaryView = { id: 'a', title: 'A', column: 'backlog', work: 'general', chain: [] };
    expect(workMark(general)).toBe('No repo');
    expect(workMark({ ...general, work: 'repo' })).toBeUndefined();
    expect(canMoveToReady(general)).toBe(false);
  });
});

describe('canMoveToReady', () => {
  it('allows only Backlog cards', () => {
    expect(canMoveToReady({ id: 'a', title: 'A', column: 'backlog', work: 'repo', chain: [] })).toBe(true);
    expect(canMoveToReady({ id: 'a', title: 'A', column: 'running', work: 'repo', chain: [] })).toBe(false);
  });
});

describe('chainLine', () => {
  it('names each agent in order with a mark for its task’s status', () => {
    const step = (agent: string, status: TaskStatus) => ({ taskId: agent, agent, status });
    expect(
      chainLine([
        step('investigator', 'done'),
        step('planner', 'cancelled'),
        step('builder', 'running'),
        step('fixer', 'failed'),
        step('waiter', 'interrupted'),
        step('sleeper', 'paused'),
        step('reviewer', 'pending'),
      ]),
    ).toBe('investigator ✓ → planner – → builder ▶ → fixer ✗ → waiter ⏸ → sleeper ‖ → reviewer');
  });
});
