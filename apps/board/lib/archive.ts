import type { CardTileView } from '@agent-board/events';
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
}

export const NO_FILTER: ArchiveFilter = { query: '', project: ANY_PROJECT, pullRequest: 'any' };

/** The choices of the pull request filter, worded like the tiles' badges. */
export const PULL_REQUEST_CHOICES: readonly { value: ArchiveFilter['pullRequest']; label: string }[] = [
  { value: 'any', label: 'Any pull request' },
  { value: 'merged', label: 'Merged' },
  { value: 'open', label: 'Pull request, not merged' },
  { value: 'none', label: 'No pull request' },
];

/** Only a Done card can be archived or deleted, so only Done tiles offer it. */
export function canPutAway(card: Pick<CardTileView, 'column'>): boolean {
  return card.column === 'done';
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
): CardTileView[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((card) => {
    if (filter.project !== ANY_PROJECT && card.projectId !== filter.project) return false;
    if (filter.pullRequest !== 'any' && pullRequestState(card) !== filter.pullRequest) return false;
    const text = `${card.title} ${names.get(card.projectId ?? '') ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** What the confirm before deleting says: that it cannot be undone, and what is kept. */
export function deleteQuestion(card: Pick<CardTileView, 'title' | 'pullRequestUrl' | 'pullRequestMerged'>): string {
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
