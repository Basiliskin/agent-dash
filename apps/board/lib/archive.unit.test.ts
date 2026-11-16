import { describe, expect, it } from 'vitest';
import type { CardTileView } from '@agent-board/events';
import {
  ARCHIVED_WHEN_CHOICES,
  NO_FILTER,
  PULL_REQUEST_CHOICES,
  archiveCount,
  archiveMergedLabel,
  countOf,
  deleteManyQuestion,
  mergedCards,
  pickedShown,
  togglePicked,
  archivedFacts,
  canDelete,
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

describe('canDelete', () => {
  it('offers delete on Done and Backlog cards, and never on a Ready card, which can start at any moment', () => {
    expect(canDelete({ column: 'done' })).toBe(true);
    expect(canDelete({ column: 'backlog' })).toBe(true);
    expect(canDelete({ column: 'ready' })).toBe(false);
    expect(canDelete({ column: 'running' })).toBe(false);
    expect(canDelete({ column: 'needs_review' })).toBe(false);
  });
});

describe('pullRequestState', () => {
  it('says whether the card has a pull request, and whether it was merged from the board', () => {
    expect(cards.map(pullRequestState)).toEqual(['merged', 'open', 'none', 'none']);
  });
});

describe('filterArchive', () => {
  it('shows every card with no filter', () => {
    expect(ids(filterArchive(cards, NO_FILTER, names, NOW))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('finds every typed word in the title or the project’s name, in any case', () => {
    expect(ids(filterArchive(cards, { ...NO_FILTER, query: '  MENU ' }, names, NOW))).toEqual(['b', 'd']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, query: 'menu website' }, names, NOW))).toEqual(['d']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, query: 'agent-dash' }, names, NOW))).toEqual(['a', 'b']);
  });

  it('narrows to one project and to what came of the pull request', () => {
    expect(ids(filterArchive(cards, { ...NO_FILTER, project: 'p1' }, names, NOW))).toEqual(['a', 'b']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, pullRequest: 'none' }, names, NOW))).toEqual(['c', 'd']);
    expect(ids(filterArchive(cards, { ...NO_FILTER, project: 'p1', pullRequest: 'open' }, names, NOW))).toEqual(['b']);
  });

  it('narrows to when the card was archived', () => {
    const at = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
    const dated = [
      tile('w', 'This week', { archivedAt: at(2) }),
      tile('m', 'This month', { archivedAt: at(20) }),
      tile('o', 'Long ago', { archivedAt: at(45) }),
      tile('u', 'Unknown'),
    ];
    const when = (archived: (typeof ARCHIVED_WHEN_CHOICES)[number]['value']) =>
      ids(filterArchive(dated, { ...NO_FILTER, archived }, names, NOW));
    expect(when('any')).toEqual(['w', 'm', 'o', 'u']);
    expect(when('week')).toEqual(['w']);
    expect(when('month')).toEqual(['w', 'm']);
    expect(when('older')).toEqual(['o', 'u']);
    expect(ARCHIVED_WHEN_CHOICES.map((c) => c.value)).toEqual(['any', 'week', 'month', 'older']);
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

  it('asks about a Backlog card without the Archive or branches, keeping a general card’s folder', () => {
    expect(deleteQuestion(tile('x', 'Menu', { column: 'backlog' }))).toBe(
      'Delete “Menu” for good? It leaves the Board and cannot be restored. Its history and attachments are kept.',
    );
    expect(deleteQuestion(tile('x', 'Report', { column: 'backlog', work: 'general' }))).toBe(
      'Delete “Report” for good? It leaves the Board and cannot be restored. ' +
        'Its history, attachments and folder are kept.',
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

describe('mergedCards', () => {
  it('is the Done cards whose pull request was merged from the board', () => {
    const running = tile('r', 'Running', { column: 'running', pullRequestUrl: URL, pullRequestMerged: true });
    expect(ids(mergedCards([...cards, running]))).toEqual(['a']);
    expect(archiveMergedLabel(3)).toBe('Archive all merged (3)');
  });
});

describe('picking several cards', () => {
  it('adds a card to the picked ones, or takes it out when it was picked', () => {
    const one = togglePicked(new Set(), 'a');
    expect([...one]).toEqual(['a']);
    expect([...togglePicked(one, 'b')]).toEqual(['a', 'b']);
    expect([...togglePicked(one, 'a')]).toEqual([]);
  });

  it('keeps only the picked cards still shown', () => {
    expect(ids(pickedShown(cards.slice(0, 2), new Set(['b', 'c'])))).toEqual(['b']);
  });

  it('asks before deleting them, counting the pull requests still open', () => {
    const open = tile('o', 'Open', { pullRequestUrl: URL });
    expect(
      deleteManyQuestion([tile('x', 'Merged', { pullRequestUrl: URL, pullRequestMerged: true }), tile('y', 'None')]),
    ).toBe(
      'Delete 2 cards for good? They leave the Archive and cannot be restored. ' +
        'Their history, attachments and branches are kept.',
    );
    expect(deleteManyQuestion([open])).toMatch(/Delete 1 card for good\?.* 1 of them still has its pull request open/);
    expect(deleteManyQuestion([open, open])).toMatch(/2 of them still have their pull request open on GitHub\.$/);
    expect(countOf(1)).toBe('1 card');
  });
});
