import { describe, expect, it } from 'vitest';
import type { BoardEvent, SessionLineView } from '@agent-board/events';
import { finishedChain } from '../domain/fixtures.test.js';
import { agentRecord, agentRuns, type CardHistory } from './agent-record.js';

const card = finishedChain();
const [build, review] = card.tasks;
const buildId = build?.id ?? '';
const reviewId = review?.id ?? '';

/** A task event with just the fields the record reads. */
const event = (type: BoardEvent['type'], taskId: string, at: string) =>
  ({ id: at, at, cardId: card.id, actor: { kind: 'server' }, type, taskId, agent: 'builder' }) as unknown as BoardEvent;

const result = (taskId: string, turns?: number, costUsd?: number): SessionLineView => ({
  id: `${taskId}-${String(turns)}`,
  taskId,
  at: 'T',
  kind: 'result',
  text: 'ok',
  ...(turns === undefined ? {} : { turns }),
  ...(costUsd === undefined ? {} : { costUsd }),
});

const history: CardHistory = {
  card,
  events: [
    event('task.started', buildId, '2026-11-13T10:00:00Z'),
    event('task.reopened', buildId, '2026-11-13T10:30:00Z'),
    event('task.finished', buildId, '2026-11-13T11:00:00Z'),
    event('task.started', reviewId, '2026-11-13T11:05:00Z'),
  ],
  results: [result(buildId, 4, 0.25), result(buildId, 2, 0.5), result(buildId), result(reviewId, 3, 0.1)],
};

describe('agentRuns', () => {
  it('lists each task the agent started, with its sessions summed and how often it was sent back', () => {
    expect(agentRuns('builder', [history])).toEqual([
      {
        cardId: card.id,
        cardTitle: card.title,
        taskId: buildId,
        title: 'Build it',
        status: 'done',
        at: '2026-11-13T11:00:00Z',
        turns: 6,
        costUsd: 0.75,
        sentBack: 1,
      },
    ]);
  });

  it('skips tasks that never started, and puts the newest first', () => {
    const notStarted: CardHistory = { ...history, events: [event('task.cancelled', buildId, '2026-11-13T09:00:00Z')] };
    const noEvents: CardHistory = { ...history, events: [] };
    const later: CardHistory = {
      ...history,
      card: { ...card, id: 'c2' },
      events: [event('task.started', buildId, '2026-11-14T09:00:00Z')],
    };
    expect(agentRuns('builder', [notStarted, noEvents, history, later]).map((r) => r.cardId)).toEqual(['c2', card.id]);
    expect(agentRuns('planner', [history])).toEqual([]);
  });
});

describe('agentRecord', () => {
  it('counts tasks, outcomes, send-backs and cost, and keeps the ten latest runs', () => {
    const run = agentRuns('builder', [history])[0];
    if (!run) throw new Error('no run');
    const failed = { ...run, status: 'failed' as const, sentBack: 0, costUsd: 1 };
    const runs = [
      run,
      failed,
      ...Array.from({ length: 10 }, () => ({ ...run, status: 'running' as const, sentBack: 0, costUsd: 0 })),
    ];
    const { record, runs: latest } = agentRecord(runs);
    expect(record).toEqual({ tasks: 12, done: 1, failed: 1, sentBack: 1, costUsd: 1.75 });
    expect(latest).toHaveLength(10);
    expect(agentRecord([])).toEqual({ record: { tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 }, runs: [] });
  });
});
