import { describe, expect, it } from 'vitest';
import type { BranchView } from '@agent-board/events';
import {
  DEFAULT_BRANCH_FILTER,
  STATUS_LABELS,
  STATUS_TONES,
  branchCardLine,
  branchCardTitle,
  branchFilters,
  branchesSizeLine,
  canTick,
  checkFirst,
  commitAge,
  deleteLabel,
  deleteQuestion,
  deletedToast,
  everySafe,
  formatBytes,
  keptSelection,
  placesLine,
  selectedLine,
  shortBranch,
  shownBranches,
  toggled,
} from './branches';

function branch(name: string, status: BranchView['status'], more: Partial<BranchView> = {}): BranchView {
  return {
    name: `task/${name}`,
    taskId: name,
    lastCommitAt: '2026-11-15T12:00:00Z',
    places: [],
    status,
    reason: 'why',
    ...more,
  };
}

const ALL = [branch('a', 'safe'), branch('b', 'safe'), branch('c', 'check'), branch('d', 'keep')];

describe('filters', () => {
  it('opens on Safe to delete, and counts each filter', () => {
    expect(DEFAULT_BRANCH_FILTER).toBe('safe');
    expect(branchFilters(ALL)).toEqual([
      { value: 'safe', label: 'Safe to delete', count: 2 },
      { value: 'check', label: 'Check first', count: 1 },
      { value: 'keep', label: 'Keep', count: 1 },
      { value: 'all', label: 'All', count: 4 },
    ]);
  });

  it('shows the branches of one status, or all', () => {
    expect(shownBranches(ALL, 'check').map((b) => b.taskId)).toEqual(['c']);
    expect(shownBranches(ALL, 'all')).toHaveLength(4);
  });
});

describe('selection', () => {
  it('cannot tick a kept branch', () => {
    expect(canTick({ status: 'keep' })).toBe(false);
    expect(canTick({ status: 'check' })).toBe(true);
  });

  it('keeps only ticked names that are still there and can still be ticked', () => {
    const now = [branch('a', 'safe'), branch('c', 'keep')];
    expect([...keptSelection(new Set(['task/a', 'task/b', 'task/c']), now)]).toEqual(['task/a']);
  });

  it('ticks and unticks names', () => {
    const ticked = toggled(new Set(['task/a']), ['task/b', 'task/c'], true);
    expect([...ticked]).toEqual(['task/a', 'task/b', 'task/c']);
    expect([...toggled(ticked, ['task/a', 'task/c'], false)]).toEqual(['task/b']);
  });

  it('selects every safe one', () => {
    expect([...everySafe(ALL)]).toEqual(['task/a', 'task/b']);
  });
});

describe('rows', () => {
  it('labels each status, with a chip tone of its own', () => {
    expect(STATUS_LABELS).toEqual({ safe: 'Safe to delete', check: 'Check first', keep: 'Keep' });
    expect(STATUS_TONES).toEqual({ safe: 'ok', check: 'warn', keep: 'quiet' });
  });

  it('shortens the branch to its task id’s first part', () => {
    expect(shortBranch({ taskId: '02cbccce-b100-4628-937d-95ba9a0be5df' })).toBe('02cbccce');
  });

  it('shows the card’s title, column and whether it is away, or that there is no card', () => {
    const card = { id: 'c1', title: 'Toast', column: 'done' as const };
    expect(branchCardTitle({ card })).toBe('Toast');
    expect(branchCardTitle({})).toBe('(no card)');
    expect(branchCardLine({ card })).toBe('Done');
    expect(branchCardLine({ card: { ...card, column: 'needs_review', away: 'archived' } })).toBe(
      'Needs review · archived',
    );
    expect(branchCardLine({})).toBe('');
  });

  it('says where else the work is, or nowhere', () => {
    expect(placesLine(['merged_pr', 'origin', 'in_base', 'later_branch'], 'main')).toBe(
      'merged PR · GitHub · in main · later branch',
    );
    expect(placesLine([], 'main')).toBe('nowhere');
  });

  it('gives the last commit’s age', () => {
    expect(commitAge({ lastCommitAt: '2026-11-15T12:00:00Z' }, new Date('2026-11-16T12:00:00Z'))).toBe('1d ago');
  });
});

describe('size line', () => {
  it('formats bytes as KB or MB', () => {
    expect(formatBytes(0)).toBe('1 KB');
    expect(formatBytes(140 * 1024)).toBe('140 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatBytes(573 * 1024 * 1024)).toBe('573 MB');
  });

  it('puts what the branches take beside the whole .git, so it reads as clutter', () => {
    const view = { branches: ALL, branchesBytes: 140 * 1024, gitBytes: 2.5 * 1024 * 1024 };
    expect(branchesSizeLine(view)).toBe(
      'Each task leaves a task/<id> branch. All 4 together take 140 KB of the 2.5 MB in .git, so deleting them ' +
        'clears clutter, not disk space.',
    );
    expect(branchesSizeLine({ ...view, branches: [branch('a', 'safe')] })).toContain('The 1 branch takes 140 KB');
    expect(branchesSizeLine({ ...view, branches: [] })).toBe(
      'Each task leaves a task/<id> branch. There are none now.',
    );
  });
});

describe('footer and confirm', () => {
  it('words the count and the button', () => {
    expect(selectedLine(0)).toBe('Tick branches to delete them');
    expect(selectedLine(3)).toBe('3 selected');
    expect(deleteLabel(0)).toBe('Delete branches');
    expect(deleteLabel(1)).toBe('Delete 1 branch');
    expect(deleteLabel(2)).toBe('Delete 2 branches');
    expect(deletedToast(1)).toBe('Deleted 1 branch');
    expect(deletedToast(3)).toBe('Deleted 3 branches');
  });

  it('asks plainly for safe branches, and says out loud when some need checking first', () => {
    expect(deleteQuestion(new Set(['task/a', 'task/b']), ALL)).toBe('Delete 2 branches?');
    expect(deleteQuestion(new Set(['task/c']), ALL)).toBe(
      'Delete 1 branch? It needs checking first: its commits may be nowhere else.',
    );
    expect(deleteQuestion(new Set(['task/a', 'task/c']), ALL)).toBe(
      'Delete 2 branches? 1 of them needs checking first: their commits may be nowhere else.',
    );
    const mixed = [...ALL, branch('e', 'check')];
    expect(deleteQuestion(new Set(['task/a', 'task/c', 'task/e']), mixed)).toContain('2 of them need checking');
    const checks = [branch('x', 'check'), branch('y', 'check')];
    expect(deleteQuestion(new Set(['task/x', 'task/y']), checks)).toBe(
      'Delete 2 branches? They all need checking first: their commits may be nowhere else.',
    );
    expect(checkFirst(new Set(['task/a', 'task/c']), ALL).map((b) => b.taskId)).toEqual(['c']);
  });
});
