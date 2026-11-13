import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { cardsToStart, heldForUsage, runningCount } from './scheduling.js';

const NOW = '2026-11-13T12:00:00.000Z';
const limits = { maxRunning: 2, usageHold: 0.8 };

function card(id: string, column: Card['column'], readyAt?: string): Card {
  return { id, title: id, goal: 'G', repoPath: '/r', column, tasks: [], ...(readyAt ? { readyAt } : {}) };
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
