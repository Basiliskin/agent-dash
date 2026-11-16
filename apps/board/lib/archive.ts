import type { CardSummaryView, CardTileView } from '@agent-board/events';
import { ago, money } from './board';
import { ANY_PROJECT } from './projects';

/** What a card's pull request came to, as far as the board knows: merged from the board, opened, or none. */
export type PullRequestState = 'merged' | 'open' | 'none';

/** What the Archive page's list is narrowed to. */
export interface ArchiveFilter {
  /** Words that must all be in the card's title or its project's name, in any case. */
  readonly query: string;
  /** A project's id, or every project. */
  readonly project: string;
  readonly pullRequest: PullRequestState | 'any';
  /** How long ago the card was archived. */
  readonly archived: ArchivedWhen;
}

/** When a card was archived: within the past week, the past 30 days, or before that. */
export type ArchivedWhen = 'any' | 'week' | 'month' | 'older';

export const NO_FILTER: ArchiveFilter = { query: '', project: ANY_PROJECT, pullRequest: 'any', archived: 'any' };

export const ARCHIVED_WHEN_CHOICES: readonly { value: ArchivedWhen; label: string }[] = [
  { value: 'any', label: 'Archived any time' },
  { value: 'week', label: 'In the past week' },
  { value: 'month', label: 'In the past 30 days' },
  { value: 'older', label: 'Over 30 days ago' },
];

const DAY_MS = 86_400_000;

function archivedWithin(card: Pick<CardTileView, 'archivedAt'>, when: ArchivedWhen, now: Date): boolean {
  if (when === 'any') return true;
  const age = now.getTime() - new Date(card.archivedAt ?? 0).getTime();
  if (when === 'week') return age <= 7 * DAY_MS;
  return when === 'month' ? age <= 30 * DAY_MS : age > 30 * DAY_MS;
}

/** The choices of the pull request filter, worded like the tiles' badges. */
export const PULL_REQUEST_CHOICES: readonly { value: ArchiveFilter['pullRequest']; label: string }[] = [
  { value: 'any', label: 'Any pull request' },
  { value: 'merged', label: 'Merged' },
  { value: 'open', label: 'Pull request, not merged' },
  { value: 'none', label: 'No pull request' },
];

/** Only a Done card can be archived, so only Done tiles offer Archive. */
export function canPutAway(card: Pick<CardTileView, 'column'>): boolean {
  return card.column === 'done';
}

/** A Done card or a Backlog card can be deleted. A Ready card can start at any moment, so it cannot. */
export function canDelete(card: Pick<CardSummaryView, 'column'>): boolean {
  return card.column === 'done' || card.column === 'backlog';
}

export function pullRequestState(card: Pick<CardTileView, 'pullRequestUrl' | 'pullRequestMerged'>): PullRequestState {
  if (card.pullRequestUrl === undefined) return 'none';
  return card.pullRequestMerged === true ? 'merged' : 'open';
}

/** The archived cards that match every part of the filter, in the order given. `names` maps project ids to names. */
export function filterArchive(
  cards: readonly CardTileView[],
  filter: ArchiveFilter,
  names: ReadonlyMap<string, string>,
  now: Date,
): CardTileView[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((card) => {
    if (filter.project !== ANY_PROJECT && card.projectId !== filter.project) return false;
    if (filter.pullRequest !== 'any' && pullRequestState(card) !== filter.pullRequest) return false;
    if (!archivedWithin(card, filter.archived, now)) return false;
    const text = `${card.title} ${names.get(card.projectId ?? '') ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** What the confirm before deleting says: that it cannot be undone, and what is kept. */
export function deleteQuestion(
  card: Pick<CardTileView, 'title' | 'column' | 'work' | 'pullRequestUrl' | 'pullRequestMerged'>,
): string {
  if (card.column === 'backlog') {
    // A Backlog card has run no task, so it has no branches; a general card's folder may hold files the user put there.
    const kept =
      card.work === 'general' ? 'Its history, attachments and folder are' : 'Its history and attachments are';
    return `Delete “${card.title}” for good? It leaves the Board and cannot be restored. ${kept} kept.`;
  }
  const pullRequest = pullRequestState(card) === 'open' ? ' Its pull request stays open on GitHub.' : '';
  return (
    `Delete “${card.title}” for good? It leaves the Board and the Archive and cannot be restored. ` +
    `Its history, attachments and branches are kept.${pullRequest}`
  );
}

/** The facts on an archived card's row: when it was archived and what it cost. */
export function archivedFacts(card: Pick<CardTileView, 'archivedAt' | 'costUsd'>, now: Date): string {
  const when = card.archivedAt === undefined ? '' : `archived ${ago(card.archivedAt, now)} · `;
  return `${when}${money(card.costUsd)}`;
}

/** The count above the list: how many archived cards show, out of how many. */
export function archiveCount(shown: number, total: number): string {
  const noun = total === 1 ? 'archived card' : 'archived cards';
  return shown === total ? `${String(total)} ${noun}` : `${String(shown)} of ${String(total)} ${noun}`;
}

/** The Done cards whose pull request was merged from the board: what "Archive all merged" puts away. */
export function mergedCards(cards: readonly CardTileView[]): CardTileView[] {
  return cards.filter((card) => canPutAway(card) && pullRequestState(card) === 'merged');
}

/** The Done heading's button, with how many cards it archives. */
export function archiveMergedLabel(count: number): string {
  return `Archive all merged (${String(count)})`;
}

/** The ids picked after a click on one row's box: added when it was not picked, taken out when it was. */
export function togglePicked(picked: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(picked);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** The picked cards still shown: a filter or another tab's change can hide or remove some. */
export function pickedShown(shown: readonly CardTileView[], picked: ReadonlySet<string>): CardTileView[] {
  return shown.filter((card) => picked.has(card.id));
}

/** What the confirm before deleting several cards at once says. */
export function deleteManyQuestion(
  cards: readonly Pick<CardTileView, 'pullRequestUrl' | 'pullRequestMerged'>[],
): string {
  const open = cards.filter((card) => pullRequestState(card) === 'open').length;
  const warning =
    open === 0
      ? ''
      : ` ${String(open)} of them still ${open === 1 ? 'has its' : 'have their'} pull request open on GitHub.`;
  return (
    `Delete ${countOf(cards.length)} for good? They leave the Archive and cannot be restored. ` +
    `Their history, attachments and branches are kept.${warning}`
  );
}

/** "1 card", "3 cards". */
export function countOf(n: number): string {
  return `${String(n)} ${n === 1 ? 'card' : 'cards'}`;
}
