import type { CardColumn, CardReviewView, CardTileView, IsoTimestamp, TaskView } from '@agent-board/events';
import { columnLabel } from './board-columns';
import { duration, flagLabel } from './fleet';
import { wasDiscarded } from './discard';

/**
 * A card waits on the user: it is in Needs review, or its running task looks stuck (Auto never acts on that). A card
 * whose Auto reply is counting down stays, so its Undo is in reach; one where Auto waits for a send-back draft does not.
 */
export function needsYou(card: CardTileView): boolean {
  return (card.column === 'needs_review' && card.auto?.waiting === undefined) || card.flag === 'looks_stuck';
}

/** The list's filters, left to right, and which cards each keeps. To merge holds Done cards whose pull request is still open. */
export const BOARD_FILTERS = [
  { id: 'needs_you', label: 'Needs you', keeps: needsYou },
  { id: 'running', label: 'Running', keeps: (c: CardTileView) => c.column === 'running' },
  { id: 'queued', label: 'Queued', keeps: (c: CardTileView) => c.column === 'ready' || c.column === 'backlog' },
  { id: 'to_merge', label: 'To merge', keeps: canMerge },
  { id: 'done', label: 'Done', keeps: (c: CardTileView) => c.column === 'done' && !canMerge(c) },
  { id: 'all', label: 'All', keeps: () => true },
] as const;

export type BoardFilter = (typeof BOARD_FILTERS)[number]['id'];

/** The board opens on what needs the user, when anything does. */
export function initialFilter(cards: readonly CardTileView[]): BoardFilter {
  return cards.some(needsYou) ? 'needs_you' : 'all';
}

/** The filter a Board address names in `?filter=`; none for a missing or unknown one, so the board picks its own. */
export function filterFromQuery(value: string | null): BoardFilter | undefined {
  return BOARD_FILTERS.find((f) => f.id === value)?.id;
}

/**
 * The Board's address for a filter, so each filter is a link; with a card, that card open as the full-screen sheet a
 * phone shows in place of the panel beside the list.
 */
export function boardHref(filter: BoardFilter, card?: string): string {
  const query = new URLSearchParams({ filter });
  if (card !== undefined) query.set('card', card);
  return `/?${query.toString()}`;
}

/**
 * The widths the board lays out for a phone: the Board's panel becomes a full-screen sheet and the sidebar a bar with
 * a menu. The CSS files say the same width in their `@media` rules.
 */
export const PHONE_QUERY = '(max-width: 640px)';

/** How many cards each filter keeps, for its chip. */
export function filterCounts(cards: readonly CardTileView[]): Record<BoardFilter, number> {
  return Object.fromEntries(BOARD_FILTERS.map((f) => [f.id, cards.filter(f.keeps).length])) as Record<
    BoardFilter,
    number
  >;
}

/** A heading in the list: a card column, or To merge, the Done cards whose pull request is still open. */
export type GroupId = CardColumn | 'to_merge';

/** The list is read top-down, so what waits on the user leads and what is finished comes last. */
const LIST_ORDER: readonly GroupId[] = ['needs_review', 'running', 'ready', 'backlog', 'to_merge', 'done'];

/** The group a card is listed under. */
export function groupOf(card: CardTileView): GroupId {
  return canMerge(card) ? 'to_merge' : card.column;
}

/** Whether the filter's chip gets a dot: To merge has one while any card waits there. */
export function filterDot(filter: BoardFilter, counts: Record<BoardFilter, number>): boolean {
  return filter === 'to_merge' && counts.to_merge > 0;
}

export interface CardGroup {
  readonly id: GroupId;
  readonly label: string;
  readonly cards: readonly CardTileView[];
  /** On the Running group: how many cards each place of its switch keeps, before the switch narrows them. */
  readonly running?: Record<RunningView, number>;
}

/** The switch on the Running heading: every running card, only those at work, or only the paused ones. */
export const RUNNING_VIEWS = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'paused', label: 'Paused' },
] as const;

export type RunningView = (typeof RUNNING_VIEWS)[number]['id'];

/** A running card whose task is paused, by the user or held until a slot frees; a stuck task at work is not. */
function isPaused(card: Pick<CardTileView, 'flag'>): boolean {
  return card.flag === 'paused';
}

function keepsRunning(view: RunningView): (card: CardTileView) => boolean {
  if (view === 'all') return () => true;
  return (card) => isPaused(card) === (view === 'paused');
}

/** How many of the Running group's cards each place of its switch keeps. */
function runningCounts(cards: readonly CardTileView[]): Record<RunningView, number> {
  return Object.fromEntries(RUNNING_VIEWS.map((v) => [v.id, cards.filter(keepsRunning(v.id)).length])) as Record<
    RunningView,
    number
  >;
}

/**
 * The cards the filter keeps, grouped under their heading in list order; empty groups are left out. The Running group
 * keeps only what its switch picks, and stays while the filter keeps any running card, so the switch stays in reach.
 */
export function listGroups(
  cards: readonly CardTileView[],
  filter: BoardFilter,
  running: RunningView = 'all',
): CardGroup[] {
  const keeps = BOARD_FILTERS.find((f) => f.id === filter)?.keeps ?? (() => true);
  const shown = cards.filter(keeps);
  return LIST_ORDER.map((id) => ({
    id,
    label: id === 'to_merge' ? 'To merge' : columnLabel(id),
    all: shown.filter((c) => groupOf(c) === id),
  }))
    .filter((group) => group.all.length > 0)
    .map(({ all, ...group }) =>
      group.id === 'running'
        ? { ...group, cards: all.filter(keepsRunning(running)), running: runningCounts(all) }
        : { ...group, cards: all },
    );
}

/** The next or previous card in the list (wrapping round), for the ↑ and ↓ keys; the first when none is selected. */
export function moveSelection(ids: readonly string[], current: string | undefined, step: 1 | -1): string | undefined {
  const at = current === undefined ? -1 : ids.indexOf(current);
  if (at === -1) return ids[0];
  return ids[(at + step + ids.length) % ids.length];
}

const REVIEW_LABELS: Record<CardReviewView['reason'], string> = {
  chain_finished: 'Ready to approve',
  plan_edit: 'Plan change proposed',
  task_failed: 'Task failed',
  resume_failed: 'Task failed',
  checkpoint: 'Try it: checkpoint',
  questions: 'Questions for you',
  blocking_findings: 'Blocking findings',
  review_notes: 'Review notes',
};

/** Whether the card's label says its agents committed nothing; blocking findings still come first. */
function showsNoChanges(review: CardReviewView): boolean {
  return review.noChanges === true && review.reason !== 'blocking_findings';
}

/** The coloured label on a card that waits for review. */
export function reviewLabel(review: CardReviewView): string {
  return showsNoChanges(review) ? 'No changes made' : REVIEW_LABELS[review.reason];
}

export type Tone = 'ok' | 'bad' | 'plan' | 'warn' | 'info' | 'quiet';

export interface Badge {
  readonly text: string;
  readonly tone: Tone;
}

const REVIEW_TONES: Record<CardReviewView['reason'], Tone> = {
  chain_finished: 'ok',
  plan_edit: 'plan',
  task_failed: 'bad',
  resume_failed: 'bad',
  checkpoint: 'plan',
  questions: 'info',
  blocking_findings: 'bad',
  review_notes: 'warn',
};

function reviewTone(review: CardReviewView): Tone {
  return showsNoChanges(review) ? 'warn' : REVIEW_TONES[review.reason];
}

/** The card's tone: what colours its top edge. Only cards that want attention have one. */
export function cardTone(card: Pick<CardTileView, 'review' | 'flag'>): Tone | undefined {
  if (card.review) return reviewTone(card.review);
  return card.flag === undefined ? undefined : 'warn';
}

/** A Done card whose pull request the user has not merged from the board yet: Merge squash-merges it on GitHub. */
export function canMerge(card: Pick<CardTileView, 'column' | 'pullRequestUrl' | 'pullRequestMerged'>): boolean {
  return card.column === 'done' && card.pullRequestUrl !== undefined && card.pullRequestMerged !== true;
}

/** Why the card waits for review, or that the user discarded it. */
function outcomeBadges(card: CardTileView): Badge[] {
  if (card.review) return [{ text: reviewLabel(card.review), tone: reviewTone(card.review) }];
  return wasDiscarded(card) ? [{ text: 'Discarded', tone: 'quiet' }] : [];
}

/** The labels across a card's top: why it waits, its badge, where it came from, and what kind of work it is. */
export function cardBadges(card: CardTileView): Badge[] {
  const badges: Badge[] = outcomeBadges(card);
  const flag = flagLabel(card.flag);
  if (flag !== undefined) badges.push({ text: flag, tone: 'warn' });
  if (card.queuePlace !== undefined) badges.push({ text: `#${String(card.queuePlace)} in line`, tone: 'info' });
  if (card.projectFull === true) badges.push({ text: 'Project at limit', tone: 'warn' });
  if (card.origin) badges.push({ text: `${originNames[card.origin.kind]} ${card.origin.label}`, tone: 'quiet' });
  badges.push(...waitsBadge(card.waitsOn ?? []), ...startedBadge(card));
  if (card.work === 'general') badges.push({ text: 'No repo', tone: 'quiet' });
  if (card.pullRequestUrl !== undefined) {
    badges.push({ text: card.pullRequestMerged === true ? 'Merged' : 'Pull request', tone: 'quiet' });
  }
  return badges;
}

/** A Ready or Running card its project's Backlog setting moved there as it was made. */
function startedBadge(card: Pick<CardTileView, 'startedByProject' | 'column'>): Badge[] {
  const started = card.startedByProject === true && (card.column === 'ready' || card.column === 'running');
  return started ? [{ text: 'Started by project', tone: 'quiet' }] : [];
}

/** A ticket card's wait for the cards that block it: the first one's title, and how many more. */
function waitsBadge(waits: readonly string[]): Badge[] {
  if (waits.length === 0) return [];
  const more = waits.length > 1 ? ` +${String(waits.length - 1)}` : '';
  return [{ text: `Waits for ${String(waits[0])}${more}`, tone: 'quiet' }];
}

const originNames = {
  schedule: 'Schedule',
  issue: 'Issue',
  webhook: 'Webhook',
  prevention: 'Prevention',
  rules_check: 'Rule check',
  ticket: 'Ticket',
} as const;

/** How long ago something happened, in a few characters: "now", "4m ago", "3h ago", "2d ago". */
export function ago(at: IsoTimestamp, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000);
  if (!(minutes >= 1)) return 'now';
  if (minutes < 60) return `${String(minutes)}m ago`;
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))}h ago`;
  return `${String(Math.floor(minutes / 1440))}d ago`;
}

/** Dollars as the board shows them; nothing spent shows as a dash. */
export function money(usd: number): string {
  return usd === 0 ? '—' : `$${usd.toFixed(2)}`;
}

/** The facts at the foot of a card: run time while it runs, then cost and when it last changed. */
export function cardFacts(card: CardTileView, now: Date): string {
  const parts = [money(card.costUsd), ago(card.updatedAt, now)];
  if (card.runMs !== undefined) parts.unshift(duration(card.runMs));
  return parts.join(' · ');
}

/** The one action that sits on a card, besides opening it. */
export type CardAction =
  | {
      kind: 'ready' | 'approve' | 'kill' | 'merge';
      label: string;
      busyLabel: string;
      /** The toast once the server has done it. */
      toast: string;
    }
  | { kind: 'none' };

/** The stop a quick action can answer: none at a checkpoint or on a card that made no changes. */
function quickReason(review: CardReviewView | undefined): CardReviewView['reason'] | undefined {
  return review?.checkpoint !== undefined || review?.noChanges ? undefined : review?.reason;
}

/**
 * A card's quick action: Move to Ready in Backlog, Approve when the work can be approved, Kill when it looks stuck,
 * Merge PR once it is Done with a pull request still open.
 * Sending a card back needs a comment, a checkpoint needs a note, and a card that made no changes needs a look first,
 * so those live in the card's panel.
 */
export function cardAction(card: CardTileView): CardAction {
  if (card.column === 'backlog')
    return { kind: 'ready', label: 'Move to Ready', busyLabel: 'Moving…', toast: 'Moved to Ready' };
  const reason = quickReason(card.review);
  if (reason === 'chain_finished')
    return { kind: 'approve', label: 'Approve', busyLabel: 'Approving…', toast: 'Approved' };
  if (reason === 'plan_edit')
    return { kind: 'approve', label: 'Approve plan', busyLabel: 'Approving…', toast: 'Plan edits applied' };
  if (card.flag === 'looks_stuck') return { kind: 'kill', label: 'Kill', busyLabel: 'Killing…', toast: 'Killed' };
  if (canMerge(card)) return { kind: 'merge', label: 'Merge PR', busyLabel: 'Merging…', toast: 'Pull request merged' };
  return { kind: 'none' };
}

/** The panel's line under each task of the chain: the first line of what its handoff note says it did. */
export function taskNote(task: Pick<TaskView, 'handoffNote'>): string | undefined {
  const done = task.handoffNote?.done.split('\n').find((line) => line.trim() !== '');
  return done?.trim();
}
