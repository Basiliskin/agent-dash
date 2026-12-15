import type { IsoTimestamp, ProjectId, QueuedCardView } from '@agent-board/events';
import { nextTask, type Card } from './card.js';
import { activeTask, resumeQueue } from './control.js';
import type { Project } from './project.js';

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

/** The limits on starting cards: the board's, and the projects whose cards run one at a time. */
export interface StartLimits extends SchedulingLimits {
  readonly oneAtATime: OneAtATime;
}

/** Whether plan usage holds new starts: it is at the threshold and its window has not reset yet. */
export function heldForUsage(usage: PlanUsage | undefined, limits: SchedulingLimits, now: IsoTimestamp): boolean {
  if (!usage || usage.fiveHourUtilization < limits.usageHold) return false;
  return usage.fiveHourResetsAt === undefined || usage.fiveHourResetsAt > now;
}

/** The projects whose cards run one at a time, by id. */
export type OneAtATime = ReadonlySet<ProjectId>;

/** Of these projects, the ones whose cards run one at a time. */
export function oneAtATimeOf(projects: readonly Pick<Project, 'id' | 'oneAtATime'>[]): OneAtATime {
  return new Set(projects.flatMap((p) => (p.oneAtATime ? [p.id] : [])));
}

/** Whether the card has a task actually running. A paused task gives its slot, and its project, up. */
function isRunning(card: Card): boolean {
  return card.column === 'running' && card.tasks.some((t) => t.status === 'running');
}

/** Cards with a task actually running. A paused task gives its slot up. */
export function runningCount(cards: readonly Card[]): number {
  return cards.filter(isRunning).length;
}

/** The one-at-a-time projects that have a card with a task running now. */
function busyProjects(cards: readonly Card[], oneAtATime: OneAtATime): Set<ProjectId> {
  return new Set(
    cards.flatMap((card) =>
      card.projectId !== undefined && oneAtATime.has(card.projectId) && isRunning(card) ? [card.projectId] : [],
    ),
  );
}

/**
 * Whether the card must wait for its project: the project runs one card at a time and another of its cards has a task
 * running. Cards in Needs review, To merge or paused do not hold the project.
 */
export function waitsForProject(card: Card, cards: readonly Card[], oneAtATime: OneAtATime): boolean {
  const others = cards.filter((c) => c.id !== card.id);
  return card.projectId !== undefined && busyProjects(others, oneAtATime).has(card.projectId);
}

/**
 * Whether a card the user (or Auto) restarts must wait: plan usage holds new starts, every slot is taken, or paused
 * tasks that could start now already wait to resume ahead of it. One held only by its busy project does not count.
 */
export function mustWaitForSlot(
  cards: readonly Card[],
  limits: StartLimits,
  usage: PlanUsage | undefined,
  now: IsoTimestamp,
): boolean {
  if (heldForUsage(usage, limits, now)) return true;
  if (runningCount(cards) >= limits.maxRunning) return true;
  return resumeQueue(cards).some((card) => !waitsForProject(card, cards, limits.oneAtATime));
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
 * tasks the user asked to resume, oldest request first, then Ready cards in the order they were moved there. A card
 * whose one-at-a-time project is busy, or gets busy with a card picked before it, is passed over, so a card of
 * another project behind it can take the slot.
 */
export function cardsToStart(
  cards: readonly Card[],
  limits: StartLimits,
  usage: PlanUsage | undefined,
  now: IsoTimestamp,
): Card[] {
  const { oneAtATime } = limits;
  if (heldForUsage(usage, limits, now)) return [];
  const free = limits.maxRunning - runningCount(cards);
  if (free <= 0) return [];
  const busy = busyProjects(cards, oneAtATime);
  const picked: Card[] = [];
  for (const card of [...resumeQueue(cards), ...readyQueue(cards)]) {
    const project = card.projectId !== undefined && oneAtATime.has(card.projectId) ? card.projectId : undefined;
    if (project !== undefined && busy.has(project)) continue;
    if (project !== undefined) busy.add(project);
    picked.push(card);
    if (picked.length === free) break;
  }
  return picked;
}

/** The Ready cards in the order they start: the order they were moved to Ready. */
export function readyQueue(cards: readonly Card[]): Card[] {
  return cards
    .filter((card) => card.column === 'ready')
    .sort((a, b) => (a.readyAt ?? '').localeCompare(b.readyAt ?? ''));
}

/**
 * The Ready cards in the order they start, each with its first agent and what it waits for: plan usage, its
 * one-at-a-time project while another of its cards runs, or else a slot.
 */
export function queuedCards(cards: readonly Card[], held: boolean, oneAtATime: OneAtATime): QueuedCardView[] {
  return readyQueue(cards).map((card) => ({
    cardId: card.id,
    cardTitle: card.title,
    agent: nextTask(card).agent,
    readyAt: card.readyAt ?? '',
    waitsFor: held ? 'usage' : waitsForProject(card, cards, oneAtATime) ? 'project' : 'slot',
  }));
}
