import type { IsoTimestamp, QueuedCardView } from '@agent-board/events';
import { nextTask, type Card } from './card.js';
import { activeTask, resumeQueue } from './control.js';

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

/** Cards with a task actually running. A paused task gives its slot up. */
export function runningCount(cards: readonly Card[]): number {
  return cards.filter((card) => card.column === 'running' && card.tasks.some((t) => t.status === 'running')).length;
}

/**
 * Whether a card the user (or Auto) restarts must wait: plan usage holds new starts, every slot is taken, or paused
 * tasks already wait to resume ahead of it.
 */
export function mustWaitForSlot(
  cards: readonly Card[],
  limits: SchedulingLimits,
  usage: PlanUsage | undefined,
  now: IsoTimestamp,
): boolean {
  if (heldForUsage(usage, limits, now)) return true;
  return runningCount(cards) >= limits.maxRunning || resumeQueue(cards).length > 0;
}

/** How far through its chain a card is: the share of its tasks that are done, cancelled ones left out. */
function progress(card: Card): number {
  const counted = card.tasks.filter((t) => t.status !== 'cancelled');
  return counted.filter((t) => t.status === 'done').length / counted.length;
}

/**
 * The running card to pause so a conflict task from To merge can have its slot: the one least far through its chain,
 * and of those the one that started last. Never another card's conflict task; none when every running card has one.
 */
export function cardToBump(cards: readonly Card[]): Card | undefined {
  return cards
    .filter((card) => {
      const task = card.column === 'running' ? activeTask(card) : undefined;
      return task?.status === 'running' && task.updatesFrom === undefined;
    })
    .map((card) => ({ card, done: progress(card) }))
    .sort((a, b) => a.done - b.done || (b.card.readyAt ?? '').localeCompare(a.card.readyAt ?? ''))[0]?.card;
}

/**
 * The cards to start now, as many as there are free slots, and none while usage holds new starts: first paused
 * tasks the user asked to resume, oldest request first, then Ready cards in the order they were moved there.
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
  return [...resumeQueue(cards), ...readyQueue(cards)].slice(0, free);
}

/** The Ready cards in the order they start: the order they were moved to Ready. */
export function readyQueue(cards: readonly Card[]): Card[] {
  return cards
    .filter((card) => card.column === 'ready')
    .sort((a, b) => (a.readyAt ?? '').localeCompare(b.readyAt ?? ''));
}

/** The Ready cards in the order they start, each with its first agent and what it waits for. */
export function queuedCards(cards: readonly Card[], held: boolean): QueuedCardView[] {
  return readyQueue(cards).map((card) => ({
    cardId: card.id,
    cardTitle: card.title,
    agent: nextTask(card).agent,
    readyAt: card.readyAt ?? '',
    waitsFor: held ? 'usage' : 'slot',
  }));
}
