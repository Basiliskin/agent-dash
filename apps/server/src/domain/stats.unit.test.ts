import { describe, expect, it } from 'vitest';
import type { BoardEvent, ProjectStatsView, SessionLineView } from '@agent-board/events';
import type { Card } from './card.js';
import type { Project } from './project.js';
import { median, stats, type CardRecord } from './stats.js';

const NOW = '2026-11-30T00:00:00.000Z';
const HOUR = 3_600_000;

/** A card with just what the stats read. */
function card(id: string, fields: Partial<Card> & { agents?: Record<string, string> } = {}): Card {
  const { agents = {}, ...rest } = fields;
  return {
    id,
    title: `Card ${id}`,
    column: 'done',
    tasks: Object.entries(agents).map(([taskId, agent]) => ({ id: taskId, agent })),
    ...rest,
  } as unknown as Card;
}

let n = 0;
/** An event with just the fields the stats read; task events name their agent. */
const ev = (type: BoardEvent['type'], at: string, task?: [string, string]): BoardEvent =>
  ({
    id: `e${String(++n)}`,
    type,
    at: `2026-11-${at}:00.000Z`,
    cardId: 'c',
    actor: { kind: 'server' },
    ...(task === undefined ? {} : { taskId: task[0], agent: task[1] }),
  }) as unknown as BoardEvent;

/** A session's `result` line; it may report its cost, how long it ran and its turns. */
const result = (
  taskId: string,
  at: string,
  reported: Pick<SessionLineView, 'costUsd' | 'durationMs' | 'turns'> = {},
): SessionLineView => ({
  id: `r${String(++n)}`,
  taskId,
  at: `2026-11-${at}:00.000Z`,
  kind: 'result',
  text: 'ok',
  ...reported,
});

const project = (id: string, archived = false) => ({ id, name: `Project ${id}`, archived }) as unknown as Project;

const builderA: [string, string] = ['a1', 'builder'];
const reviewerA: [string, string] = ['a2', 'reviewer'];

/** Sent back once, then approved and merged. One session before the period counts only in its whole cost. */
const a: CardRecord = {
  card: card('a', { projectId: 'p1', agents: { a1: 'builder', a2: 'reviewer' }, pullRequestMergedAt: '2026-11-27' }),
  events: [
    ev('card.created', '24T00:00'),
    ev('card.moved_to_ready', '24T01:00'),
    ev('card.started', '24T01:00'),
    ev('task.finished', '24T03:00', builderA),
    ev('card.review_requested', '24T04:00'),
    ev('card.rejected', '25T00:00'),
    ev('task.reopened', '25T01:00', builderA),
    ev('task.finished', '25T03:00', builderA),
    ev('task.finished', '25T04:00', reviewerA),
    ev('card.approved', '26T00:00'),
    ev('card.approved', '28T00:00'),
  ],
  results: [
    result('a1', '01T00:00', { costUsd: 3 }),
    result('a1', '24T02:00', { costUsd: 1, durationMs: 60_000, turns: 10 }),
    result('a1', '25T02:00', { costUsd: 0.5, durationMs: 120_000, turns: 20 }),
    result('a2', '25T05:00', { costUsd: 0.2 }),
  ],
};

/** Made before the period, approved in it first try. Its one session belongs to no task it has now. */
const b: CardRecord = {
  card: card('b', { projectId: 'p1' }),
  events: [ev('card.created', '20T00:00'), ev('card.moved_to_ready', '20T00:00'), ev('card.approved', '27T00:00')],
  results: [result('gone', '26T00:00', { costUsd: 2 })],
};

/** Waits in Backlog. */
const c: CardRecord = {
  card: card('c', { projectId: 'p1', column: 'backlog' }),
  events: [ev('card.created', '28T00:00')],
  results: [],
};

/** Running; its builder's run failed, so that session was rework. */
const d: CardRecord = {
  card: card('d', { projectId: 'p1', column: 'running', agents: { d1: 'builder' } }),
  events: [
    ev('card.created', '27T00:00'),
    ev('card.started', '27T01:00'),
    ev('task.failed', '28T02:00', ['d1', 'builder']),
  ],
  results: [result('d1', '28T01:00', { costUsd: 0.4 }), result('d1', '28T01:30')],
};

/** Sent back four times and stopped at a checkpoint, never moved to Ready; two of its tasks failed. */
const f: CardRecord = {
  card: card('f', { projectId: 'p1', agents: { f1: 'planner', f2: 'checker' } }),
  events: [
    ev('card.created', '23T00:00'),
    ev('card.started', '23T01:00'),
    ev('card.review_requested', '23T02:00'),
    ...['23T03:00', '23T04:00', '23T05:00', '23T06:00'].map((at) => ev('card.rejected', at)),
    ev('task.failed', '28T12:00', ['f1', 'planner']),
    ev('task.killed', '29T00:00', ['f2', 'checker']),
    ev('card.stopped_at_checkpoint', '29T01:00'),
    ev('card.rejected', '29T02:00'),
  ],
  results: [],
};

/** Deleted from Backlog, in no project, with no events. */
const e: CardRecord = {
  card: card('e', { column: 'backlog', away: { kind: 'deleted', at: NOW } }),
  events: [],
  results: [],
};

/** Done in an archived project. */
const g: CardRecord = {
  card: card('g', { projectId: 'p3' }),
  events: [ev('card.approved', '29T00:00')],
  results: [],
};

const view = stats(
  [a, b, c, d, f, e, g],
  [project('p1'), project('p2', true), project('p3', true), project('p4')],
  7,
  NOW,
);
function first(views: readonly ProjectStatsView[]): ProjectStatsView {
  const found = views[0];
  if (found === undefined) throw new Error('no project');
  return found;
}
const p1 = first(view.projects);

describe('stats', () => {
  it('covers the days before now', () => {
    expect(view).toMatchObject({ days: 7, from: '2026-11-23T00:00:00.000Z', to: NOW });
  });

  it('lists every project, and an archived one only when something happened in it', () => {
    expect(view.projects.map((p) => [p.projectId, p.name])).toEqual([
      ['p1', 'Project p1'],
      ['p3', 'Project p3'],
      ['p4', 'Project p4'],
    ]);
    expect(view.all).toMatchObject({ name: 'All projects', done: 4 });
    expect(view.all.projectId).toBeUndefined();
  });

  it('counts done cards, spend in the period, and what each done card cost in all', () => {
    expect(p1.done).toBe(3);
    expect(p1.spendUsd).toBeCloseTo(2.1);
    expect(p1.costPerDoneUsd).toBeCloseTo((4.7 + 2 + 0) / 3);
    expect(p1.priciest).toEqual([
      { cardId: 'a', title: 'Card a', costUsd: 4.7 },
      { cardId: 'b', title: 'Card b', costUsd: 2 },
      { cardId: 'f', title: 'Card f', costUsd: 0 },
    ]);
  });

  it('times Move to Ready to first Done, and counts send-backs before Done', () => {
    expect(p1.medianReadyToDoneMs).toBe(((47 + 168) / 2) * HOUR);
    expect(p1.firstTry).toBeCloseTo(1 / 3);
    expect(p1.sendBacks).toEqual([1, 1, 0, 1]);
  });

  it('counts failed and killed runs among the runs that ended, and the cards open now', () => {
    expect(p1.taskFailureRate).toBe(3 / 6);
    expect(p1.open).toBe(2);
    expect(view.all.open).toBe(2);
  });

  it('follows the cards made in the period as far as they got', () => {
    expect(p1.funnel).toEqual({ created: 4, started: 3, reachedReview: 2, done: 2, merged: 1 });
  });

  it('counts reruns after a send-back and runs that failed as rework', () => {
    expect(p1.reworkUsd).toBeCloseTo(0.9);
  });

  it('splits spend into equal steps, by agent', () => {
    expect(p1.spendOverTime).toHaveLength(7);
    expect(p1.spendOverTime.map((s) => s.from.slice(0, 10))[1]).toBe('2026-11-24');
    expect(p1.spendOverTime.map((s) => s.spend)).toEqual([
      [],
      [{ agent: 'builder', usd: 1 }],
      [
        { agent: 'builder', usd: 0.5 },
        { agent: 'reviewer', usd: 0.2 },
      ],
      [],
      [],
      [{ agent: 'builder', usd: 0.4 }],
      [],
    ]);
    expect(stats([], [], 30, NOW).all.spendOverTime).toHaveLength(10);
    expect(stats([], [], 90, NOW).all.spendOverTime).toHaveLength(15);
  });

  it('sums each agent, the most spent first, with its median session', () => {
    expect(p1.agents).toEqual([
      { agent: 'builder', sessions: 4, spendUsd: 1.9, failed: 1, medianSessionMs: 90_000, medianTurns: 15 },
      { agent: 'reviewer', sessions: 1, spendUsd: 0.2, failed: 0 },
      { agent: 'checker', sessions: 0, spendUsd: 0, failed: 1 },
      { agent: 'planner', sessions: 0, spendUsd: 0, failed: 1 },
    ]);
  });

  it('leaves out the numbers it has nothing to count for', () => {
    const empty = view.projects[2];
    expect(empty).toEqual({
      projectId: 'p4',
      name: 'Project p4',
      done: 0,
      spendUsd: 0,
      open: 0,
      funnel: { created: 0, started: 0, reachedReview: 0, done: 0, merged: 0 },
      sendBacks: [0, 0, 0, 0],
      reworkUsd: 0,
      spendOverTime: expect.any(Array) as unknown,
      agents: [],
      priciest: [],
    });
  });
});

describe('median', () => {
  it('is the middle value, or the mean of the two middle ones', () => {
    expect(median([])).toBeUndefined();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 10])).toBe(3.5);
  });
});
