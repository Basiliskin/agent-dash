import { describe, expect, it } from 'vitest';
import type { Card, Task } from './card.js';
import {
  cardToBump,
  cardsToStart,
  heldForUsage,
  mustWaitForSlot,
  oneAtATimeOf,
  queuedCards,
  readyQueue,
  runningCount,
  waitsForProject,
} from './scheduling.js';

const NOW = '2026-11-13T12:00:00.000Z';
const NONE: ReadonlySet<string> = new Set();
const limits = { maxRunning: 2, usageHold: 0.8, oneAtATime: NONE };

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
    expect(queuedCards(cards, false, NONE)).toEqual([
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
    expect(queuedCards([ready('x')], true, NONE)).toMatchObject([{ readyAt: '', waitsFor: 'usage' }]);
  });
});

describe('one card at a time in a project', () => {
  const LIMITED: ReadonlySet<string> = new Set(['solo']);
  const inProject = (c: Card, projectId: string): Card => ({ ...c, projectId });
  const roomy = { ...limits, maxRunning: 3, oneAtATime: LIMITED };

  it('passes over a Ready card while another card of its project runs, so another project gets the slot', () => {
    const cards = [
      inProject(card('running', 'running'), 'solo'),
      inProject(card('held', 'ready', '2026-11-13T10:00:00.000Z'), 'solo'),
      inProject(card('other', 'ready', '2026-11-13T11:00:00.000Z'), 'free'),
      card('loose', 'ready', '2026-11-13T12:00:00.000Z'),
    ];
    expect(cardsToStart(cards, roomy, undefined, NOW).map((c) => c.id)).toEqual(['other', 'loose']);
    const unlimited = { ...roomy, oneAtATime: NONE };
    expect(cardsToStart(cards, unlimited, undefined, NOW).map((c) => c.id)).toEqual(['held', 'other']);
  });

  it('starts only the first of the project’s waiting cards, and a resume counts as its start', () => {
    const cards = [
      inProject(paused('resuming', '2026-11-13T09:00:00.000Z'), 'solo'),
      inProject(card('first', 'ready', '2026-11-13T10:00:00.000Z'), 'solo'),
      inProject(card('second', 'ready', '2026-11-13T11:00:00.000Z'), 'solo'),
    ];
    expect(cardsToStart(cards, roomy, undefined, NOW).map((c) => c.id)).toEqual(['resuming']);
    expect(cardsToStart(cards.slice(1), roomy, undefined, NOW).map((c) => c.id)).toEqual(['first']);
  });

  it('lets paused cards and cards waiting for review leave the project free', () => {
    const cards = [
      inProject(paused('paused'), 'solo'),
      inProject(card('review', 'needs_review'), 'solo'),
      inProject(card('next', 'ready', NOW), 'solo'),
    ];
    expect(cardsToStart(cards, roomy, undefined, NOW).map((c) => c.id)).toEqual(['next']);
  });

  it('picks out the projects that run one card at a time', () => {
    const projects = [
      { id: 'solo', oneAtATime: true },
      { id: 'free', oneAtATime: false },
    ];
    expect([...oneAtATimeOf(projects)]).toEqual(['solo']);
  });

  it('lets another project’s restart start while a task held only by its busy project waits ahead of it', () => {
    const held = inProject(paused('held', '2026-11-13T11:00:00.000Z'), 'solo');
    const cards = [inProject(card('running', 'running'), 'solo'), held];
    expect(cardsToStart(cards, roomy, undefined, NOW)).toEqual([]);
    expect(mustWaitForSlot(cards, roomy, undefined, NOW)).toBe(false);
    expect(mustWaitForSlot(cards, { ...roomy, oneAtATime: NONE }, undefined, NOW)).toBe(true);
  });

  it('says which card waits for its project, never for its own running task', () => {
    const running = inProject(card('running', 'running'), 'solo');
    const waiting = inProject(card('waiting', 'ready', NOW), 'solo');
    expect(waitsForProject(waiting, [running, waiting], LIMITED)).toBe(true);
    expect(waitsForProject(running, [running, waiting], LIMITED)).toBe(false);
    expect(waitsForProject(waiting, [running, waiting], NONE)).toBe(false);
    expect(waitsForProject(card('loose', 'ready'), [running], LIMITED)).toBe(false);
  });

  it('shows a Ready card held by its project as waiting for it, unless usage holds every start', () => {
    const waiting: Card = {
      ...inProject(card('waiting', 'ready', NOW), 'solo'),
      tasks: [{ id: 'w-t', agent: 'builder', title: 'T', status: 'pending' }],
    };
    const cards = [inProject(card('running', 'running'), 'solo'), waiting];
    expect(queuedCards(cards, false, LIMITED)).toMatchObject([{ cardId: 'waiting', waitsFor: 'project' }]);
    expect(queuedCards(cards, true, LIMITED)).toMatchObject([{ cardId: 'waiting', waitsFor: 'usage' }]);
  });
});
