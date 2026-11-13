import type { IsoTimestamp } from '@agent-board/events';
import type { Card } from './card.js';

/** The latest plan usage a session reported. */
export interface PlanUsage {
  readonly fiveHourUtilization: number;
  readonly fiveHourResetsAt?: IsoTimestamp;
}

export interface SchedulingLimits {
  /** At most this many cards run at once. */
  readonly maxRunning: number;
  /** New starts wait while five-hour usage is at or above this share, 0 to 1. */
  readonly usageHold: number;
}

/** Whether plan usage holds new starts: it is at the threshold and its window has not reset yet. */
export function heldForUsage(usage: PlanUsage | undefined, limits: SchedulingLimits, now: IsoTimestamp): boolean {
  if (!usage || usage.fiveHourUtilization < limits.usageHold) return false;
  return usage.fiveHourResetsAt === undefined || usage.fiveHourResetsAt > now;
}

export function runningCount(cards: readonly Card[]): number {
  return cards.filter((card) => card.column === 'running').length;
}

/**
 * The Ready cards to start now, in the order they were moved to Ready,
 * as many as there are free slots, and none while usage holds new starts.
 */
export function cardsToStart(
  cards: readonly Card[],
  limits: SchedulingLimits,
  usage: PlanUsage | undefined,
  now: IsoTimestamp,
): Card[] {
  if (heldForUsage(usage, limits, now)) return [];
  const free = limits.maxRunning - runningCount(cards);
  if (free <= 0) return [];
  return cards
    .filter((card) => card.column === 'ready')
    .sort((a, b) => (a.readyAt ?? '').localeCompare(b.readyAt ?? ''))
    .slice(0, free);
}
