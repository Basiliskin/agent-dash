import { describe, expect, it } from 'vitest';
import type { Card, Task } from './card.js';
import {
  cardToBump,
  cardsToStart,
  heldForUsage,
  mustWaitForSlot,
  queuedCards,
  readyQueue,
  runningCount,
  waitingForProject,
} from './scheduling.js';

const NOW = '2026-11-13T12:00:00.000Z';
const limits = { maxRunning: 2, usageHold: 0.8 };

function card(id: string, column: Card['column'], readyAt?: string): Card {
  const tasks: Task[] =
    column === 'running' ? [{ id: `${id}-t`, agent: 'builder', title: 'T', status: 'running' }] : [];
  return {
    id,
    title: id,
    goal: 'G',
    work: { kind: 'repo', repoPath: '/r' },
    column,
    tasks,
    ...(readyAt ? { readyAt } : {}),
  };
}

/** A Running card whose task is paused, waiting to resume when `requestedAt` is given. */
function paused(id: string, requestedAt?: string): Card {
  const task: Task = { id: `${id}-t`, agent: 'builder', title: 'T', status: 'paused' };
  return { ...card(id, 'running'), tasks: [requestedAt ? { ...task, resumeRequestedAt: requestedAt } : task] };
}

describe('heldForUsage', () => {
  it('holds new starts while usage is at the threshold and its window has not reset', () => {
    expect(heldForUsage({ fiveHourUtilization: 0.8 }, limits, NOW)).toBe(true);
    expect(heldForUsage({ fiveHourUtilization: 0.9, fiveHourResetsAt: '2026-11-13T13:00:00.000Z' }, limits, NOW)).toBe(
      true,
    );
  });

  it('lets tasks start below the threshold, after the window reset, or before any usage is known', () => {
    expect(heldForUsage({ fiveHourUtilization: 0.79 }, limits, NOW)).toBe(false);
    expect(heldForUsage({ fiveHourUtilization: 0.95, fiveHourResetsAt: '2026-11-13T11:00:00.000Z' }, limits, NOW)).toBe(
      false,
    );
    expect(heldForUsage(undefined, limits, NOW)).toBe(false);
  });
});

describe('mustWaitForSlot', () => {
  it('lets a restart start at once while a slot is free and nothing waits ahead of it', () => {
    expect(mustWaitForSlot([card('a', 'running'), paused('p'), card('r', 'ready')], limits, undefined, NOW)).toBe(
      false,
    );
  });

  it('makes it wait while every slot is taken, a paused task waits to resume, or usage holds new starts', () => {
    expect(mustWaitForSlot([card('a', 'running'), card('b', 'running')], limits, undefined, NOW)).toBe(true);
    expect(mustWaitForSlot([paused('p', '2026-11-13T11:00:00.000Z')], limits, undefined, NOW)).toBe(true);
    expect(mustWaitForSlot([], limits, { fiveHourUtilization: 0.9 }, NOW)).toBe(true);
  });
});

describe('cardsToStart', () => {
  it('starts Ready cards in the order they were moved there, up to the free slots', () => {
    const cards = [
      card('late', 'ready', '2026-11-13T11:02:00.000Z'),
      card('running', 'running'),
      card('early', 'ready', '2026-11-13T11:01:00.000Z'),
      card('backlog', 'backlog'),
    ];
    expect(runningCount(cards)).toBe(1);
    expect(cardsToStart(cards, limits, undefined, NOW).map((c) => c.id)).toEqual(['early']);
    expect(readyQueue(cards).map((c) => c.id)).toEqual(['early', 'late']);
  });

  it('starts nothing when every slot is taken or usage holds new starts', () => {
    const full = [card('a', 'running'), card('b', 'running'), card('c', 'ready', NOW)];
    expect(cardsToStart(full, limits, undefined, NOW)).toEqual([]);
    const waiting = [card('c', 'ready', NOW), card('d', 'ready')];
    expect(cardsToStart(waiting, limits, { fiveHourUtilization: 0.85 }, NOW)).toEqual([]);
    expect(cardsToStart(waiting, limits, undefined, NOW).map((c) => c.id)).toEqual(['d', 'c']);
    expect(cardsToStart([...waiting].reverse(), limits, undefined, NOW).map((c) => c.id)).toEqual(['d', 'c']);
  });
});

describe('cardsToStart with paused tasks', () => {
  it('frees a paused task’s slot, and resumes asked-for tasks first, oldest request first', () => {
    const cards = [
      card('ready', 'ready', '2026-11-13T10:00:00.000Z'),
      paused('idle'),
      paused('second', '2026-11-13T11:30:00.000Z'),
      paused('first', '2026-11-13T11:00:00.000Z'),
    ];
    expect(runningCount(cards)).toBe(0);
    expect(cardsToStart(cards, limits, undefined, NOW).map((c) => c.id)).toEqual(['first', 'second']);
    expect(cardsToStart(cards, { ...limits, maxRunning: 3 }, undefined, NOW).map((c) => c.id)).toEqual([
      'first',
      'second',
      'ready',
    ]);
  });
});

describe('cardToBump', () => {
  const task = (status: Task['status'], extra: Partial<Task> = {}): Task => ({
    ...{ id: `t-${status}`, agent: 'builder', title: 'T', status },
    ...extra,
  });
  const chain = (id: string, readyAt: string, ...tasks: Task[]): Card => ({ ...card(id, 'running', readyAt), tasks });

  it('picks the running card least far through its chain, the one that started last among equals', () => {
    const halfway = chain('halfway', '2026-11-13T09:00:00.000Z', task('done'), task('running'));
    const early = chain('early', '2026-11-13T09:00:00.000Z', task('running'), task('pending'), task('cancelled'));
    const later = chain('later', '2026-11-13T10:00:00.000Z', task('running'), task('pending'));
    expect(cardToBump([halfway, early, later])?.id).toBe('later');
    expect(cardToBump([halfway, early])?.id).toBe('early');
    const noReady = chain('no-ready', '', task('running'));
    expect(cardToBump([noReady, early])?.id).toBe('early');
    expect(cardToBump([early, noReady])?.id).toBe('early');
  });

  it('never bumps a paused task, a card not running, or another conflict task', () => {
    const conflict = chain(
      'conflict',
      '2026-11-13T09:00:00.000Z',
      task('done'),
      task('running', { updatesFrom: 'main' }),
    );
    expect(
      cardToBump([conflict, paused('p'), card('r', 'ready'), { ...card('x', 'running'), tasks: [] }]),
    ).toBeUndefined();
  });
});

describe('queuedCards', () => {
  const ready = (id: string, readyAt?: string): Card => ({
    ...card(id, 'ready', readyAt),
    tasks: [{ id: `${id}-t`, agent: 'investigator', title: 'T', status: 'pending' }],
  });

  it('lists the Ready cards in start order with their first agent and what they wait for', () => {
    const cards = [ready('late', '2026-11-13T11:00:00.000Z'), ready('early', '2026-11-13T10:00:00.000Z')];
    expect(queuedCards(cards, false)).toEqual([
      {
        cardId: 'early',
        cardTitle: 'early',
        agent: 'investigator',
        readyAt: '2026-11-13T10:00:00.000Z',
        waitsFor: 'slot',
      },
      {
        cardId: 'late',
        cardTitle: 'late',
        agent: 'investigator',
        readyAt: '2026-11-13T11:00:00.000Z',
        waitsFor: 'slot',
      },
    ]);
    expect(queuedCards([ready('x')], true)).toMatchObject([{ readyAt: '', waitsFor: 'usage' }]);
  });
});

describe('project limits', () => {
  const projects = new Map([['dash', 1]]);
  const wide = { maxRunning: 5, usageHold: 0.8, projects };
  const inProject = (c: Card, projectId: string): Card => ({ ...c, projectId });
  const ready = (id: string, projectId: string | undefined, minute: number): Card => {
    const c = card(id, 'ready', `2026-11-13T11:0${String(minute)}:00.000Z`);
    return {
      ...(projectId === undefined ? c : inProject(c, projectId)),
      tasks: [{ id: `${id}-t`, agent: 'builder', title: 'T', status: 'pending' }],
    };
  };

  it('holds a Ready card while its project has as many cards in Running or Needs review as its limit', () => {
    for (const working of [inProject(card('w', 'running'), 'dash'), inProject(card('w', 'needs_review'), 'dash')]) {
      const cards = [working, ready('next', 'dash', 1), ready('shop', 'shop', 2), ready('loose', undefined, 3)];
      expect(cardsToStart(cards, wide, undefined, NOW).map((c) => c.id)).toEqual(['shop', 'loose']);
      expect(queuedCards(cards, false, projects).map((q) => q.waitsFor)).toEqual(['project', 'slot', 'slot']);
    }
  });

  it('counts a paused card and an earlier Ready card of the project, but not a Done one', () => {
    const cards = [
      inProject(card('done', 'done'), 'dash'),
      ready('first', 'dash', 1),
      ready('second', 'dash', 2),
      inProject(paused('p'), 'shop'),
      ready('shop', 'shop', 3),
    ];
    const both = new Map([...projects, ['shop', 1]]);
    expect(cardsToStart(cards, { ...wide, projects: both }, undefined, NOW).map((c) => c.id)).toEqual(['first']);
    expect(queuedCards(cards, true, both).map((q) => q.waitsFor)).toEqual(['usage', 'project', 'project']);
  });

  it('names the Ready cards their project holds', () => {
    const cards = [inProject(card('w', 'running'), 'dash'), ready('next', 'dash', 1), ready('shop', 'shop', 2)];
    expect([...waitingForProject(cards, projects)]).toEqual(['next']);
    expect(waitingForProject(cards, new Map()).size).toBe(0);
  });

  it('never holds a paused task asked to resume, and lets a project without a limit run freely', () => {
    const resuming = inProject(paused('p', '2026-11-13T10:00:00.000Z'), 'dash');
    const cards = [
      resuming,
      inProject(card('w', 'needs_review'), 'dash'),
      ready('a', 'shop', 1),
      ready('b', 'shop', 2),
    ];
    expect(cardsToStart(cards, wide, undefined, NOW).map((c) => c.id)).toEqual(['p', 'a', 'b']);
  });
});
