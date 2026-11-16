import { describe, expect, it } from 'vitest';
import type { CardTileView } from '@agent-board/events';
import {
  NO_FILTER,
  PULL_REQUEST_CHOICES,
  archiveCount,
  archivedFacts,
  canPutAway,
  deleteQuestion,
  filterArchive,
  pullRequestState,
} from './archive';

const NOW = new Date('2026-11-16T12:00:00.000Z');
const URL = 'https://github.com/o/r/pull/1';

function tile(id: string, title: string, extra: Partial<CardTileView> = {}): CardTileView {
  return {
    id,
    title,
    column: 'done',
    work: 'repo',
    chain: [],
    costUsd: 0,
    costLimitUsd: 5,
    updatedAt: NOW.toISOString(),
    ...extra,
  };
}

const names = new Map([
  ['p1', 'agent-dash'],
  ['p2', 'website'],
]);
const cards = [
  tile('a', 'New Card UI', { projectId: 'p1', pullRequestUrl: URL, pullRequestMerged: true }),
  tile('b', 'Fix the menu', { projectId: 'p1', pullRequestUrl: URL }),
  tile('c', 'Write the report', { work: 'general' }),
  tile('d', 'Menu colours', { projectId: 'p2' }),
];
const ids = (shown: readonly CardTileView[]) => shown.map((c) => c.id);

describe('canPutAway', () => {
  it('offers archive and delete on Done cards only', () => {
    expect(canPutAway({ column: 'done' })).toBe(true);
    expect(canPutAway({ column: 'needs_review' })).toBe(false);
    expect(canPutAway({ column: 'running' })).toBe(false);
  });
});

describe('pullRequestState', () => {
  it('says whether the card has a pull request, and whether it was merged from the board', () => {
    expect(cards.map(pullRequestState)).toEqual(['merged', 'open', 'none', 'none']);
  });
});

describe('filterArchive', () => {
  it('shows every card with no filter', () => {
    expect(ids(filterArchive(cards, NO_FILTER, names))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('finds every typed word in the title or the project’s name, in any case', () => {
    expect(ids(filterArchive(cards, { ...NO_FILTER, query: '  MENU ' }, names))).toEqual(['b', 'd']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, query: 'menu website' }, names))).toEqual(['d']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, query: 'agent-dash' }, names))).toEqual(['a', 'b']);
  });

  it('narrows to one project and to what came of the pull request', () => {
    expect(ids(filterArchive(cards, { ...NO_FILTER, project: 'p1' }, names))).toEqual(['a', 'b']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, pullRequest: 'none' }, names))).toEqual(['c', 'd']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, project: 'p1', pullRequest: 'open' }, names))).toEqual(['b']);
  });

  it('offers each pull request state once, with any first', () => {
    expect(PULL_REQUEST_CHOICES.map((c) => c.value)).toEqual(['any', 'merged', 'open', 'none']);
  });
});

describe('deleteQuestion', () => {
  it('says it cannot be undone and what is kept, and warns of a pull request still open', () => {
    expect(deleteQuestion(tile('x', 'Menu'))).toBe(
      'Delete “Menu” for good? It leaves the Board and the Archive and cannot be restored. ' +
        'Its history, attachments and branches are kept.',
    );
    expect(deleteQuestion(tile('x', 'Menu', { pullRequestUrl: URL }))).toMatch(
      /kept\. Its pull request stays open on GitHub\.$/,
    );
  });
});

describe('archivedFacts', () => {
  it('says when the card was archived and what it cost', () => {
    const at = '2026-11-14T12:00:00.000Z';
    expect(archivedFacts({ archivedAt: at, costUsd: 3.1 }, NOW)).toBe('archived 2d ago · $3.10');
    expect(archivedFacts({ costUsd: 0 }, NOW)).toBe('—');
  });
});

describe('archiveCount', () => {
  it('counts the cards shown, and out of how many when a filter hides some', () => {
    expect(archiveCount(4, 4)).toBe('4 archived cards');
    expect(archiveCount(1, 1)).toBe('1 archived card');
    expect(archiveCount(2, 4)).toBe('2 of 4 archived cards');
  });
});
