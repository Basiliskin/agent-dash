import { describe, expect, it } from 'vitest';
import type { CardTileView } from '@agent-board/events';
import type { BoardFilter } from './board';
import {
  BOARD_FILTERS,
  PHONE_QUERY,
  RUNNING_VIEWS,
  ago,
  boardHref,
  canMerge,
  cardAction,
  cardBadges,
  cardFacts,
  cardTone,
  filterCounts,
  filterDot,
  filterFromQuery,
  groupOf,
  initialFilter,
  listGroups,
  money,
  moveSelection,
  needsYou,
  reviewLabel,
  taskNote,
} from './board';

const NOW = new Date('2026-11-14T12:00:00.000Z');

function tile(id: string, column: CardTileView['column'], extra: Partial<CardTileView> = {}): CardTileView {
  return {
    id,
    title: `Card ${id}`,
    column,
    work: 'repo',
    chain: [],
    costUsd: 0,
    costLimitUsd: 5,
    updatedAt: NOW.toISOString(),
    ...extra,
  };
}

const review = (reason: NonNullable<CardTileView['review']>['reason']) => ({ reason, summary: 's' });
const cards = [
  tile('b', 'backlog'),
  tile('d', 'done'),
  tile('r', 'running'),
  tile('s', 'running', { flag: 'looks_stuck' }),
  tile('n', 'needs_review', { review: review('chain_finished') }),
  tile('q', 'ready'),
  tile('m', 'done', { pullRequestUrl: 'https://github.com/o/r/pull/1' }),
  tile('g', 'done', { pullRequestUrl: 'https://github.com/o/r/pull/2', pullRequestMerged: true }),
];

describe('needsYou and the filters', () => {
  it('counts what waits on the user, and opens on it when there is any', () => {
    expect(cards.filter(needsYou).map((c) => c.id)).toEqual(['s', 'n']);
    expect(filterCounts(cards)).toEqual({ needs_you: 2, running: 2, queued: 2, to_merge: 1, done: 2, all: 8 });
    expect(initialFilter(cards)).toBe('needs_you');
    expect(initialFilter([tile('b', 'backlog')])).toBe('all');
    expect(BOARD_FILTERS.map((f) => f.label)).toEqual(['Needs you', 'Running', 'Queued', 'To merge', 'Done', 'All']);
  });

  it('keeps a card whose Auto reply counts down, so Undo is in reach, and leaves out one waiting for a draft', () => {
    const answering = tile('a', 'needs_review', { auto: { on: true, pending: { reply: 'Approve', dueAt: 'x' } } });
    const drafting = tile('w', 'needs_review', { auto: { on: true, waiting: 'Waiting for the send-back draft' } });
    const undone = tile('u', 'needs_review', { auto: { on: true, held: 'You pressed Undo' } });
    expect([answering, drafting, undone].filter(needsYou).map((c) => c.id)).toEqual(['a', 'u']);
  });

  it('puts a Done card whose pull request is still open in To merge, and only there', () => {
    expect(listGroups(cards, 'to_merge').flatMap((g) => g.cards.map((c) => c.id))).toEqual(['m']);
    expect(listGroups(cards, 'done').flatMap((g) => g.cards.map((c) => c.id))).toEqual(['d', 'g']);
    expect(groupOf(tile('m', 'done', { pullRequestUrl: 'u' }))).toBe('to_merge');
    expect(groupOf(tile('r', 'running', { pullRequestUrl: 'u' }))).toBe('running');
  });

  it('dots the To merge chip only while something waits there', () => {
    const counts = filterCounts(cards);
    expect(filterDot('to_merge', counts)).toBe(true);
    expect(filterDot('to_merge', { ...counts, to_merge: 0 })).toBe(false);
    expect(filterDot('done', counts)).toBe(false);
  });
});

describe('the Board’s address', () => {
  it('reads a known filter from the query and nothing else, so the board picks its own', () => {
    expect(filterFromQuery('running')).toBe('running');
    expect(filterFromQuery('to_merge')).toBe('to_merge');
    expect(filterFromQuery('nonsense')).toBeUndefined();
    expect(filterFromQuery(null)).toBeUndefined();
  });

  it('links each filter, and a card open as the phone’s sheet, back to what it reads', () => {
    expect(boardHref('needs_you')).toBe('/?filter=needs_you');
    expect(boardHref('all', 'c1')).toBe('/?filter=all&card=c1');
    const query = new URLSearchParams(boardHref('done', 'a&b').slice(2));
    expect(filterFromQuery(query.get('filter'))).toBe('done');
    expect(query.get('card')).toBe('a&b');
  });

  it('names the phone’s width as a media query', () => {
    expect(PHONE_QUERY).toBe('(max-width: 640px)');
  });
});

describe('listGroups', () => {
  it('groups the kept cards under their column, Needs review first, leaving empty groups out', () => {
    expect(listGroups(cards, 'all').map((g) => [g.label, g.cards.map((c) => c.id)])).toEqual([
      ['Needs review', ['n']],
      ['Running', ['r', 's']],
      ['Ready', ['q']],
      ['Backlog', ['b']],
      ['To merge', ['m']],
      ['Done', ['d', 'g']],
    ]);
    expect(listGroups(cards, 'needs_you').map((g) => g.id)).toEqual(['needs_review', 'running']);
  });

  it('keeps every card for a filter it does not know', () => {
    expect(listGroups(cards, 'unknown' as never).flatMap((g) => g.cards.map((c) => c.id))).toHaveLength(cards.length);
  });

  describe('the Running switch', () => {
    it('reads All, Running, Paused', () => {
      expect(RUNNING_VIEWS.map((v) => v.label)).toEqual(['All', 'Running', 'Paused']);
    });

    const fleet = [
      tile('w', 'running'),
      tile('p', 'running', { flag: 'paused' }),
      tile('s', 'running', { flag: 'looks_stuck' }),
      tile('d', 'done'),
    ];
    const running = (view: Parameters<typeof listGroups>[2], filter: BoardFilter = 'all') =>
      listGroups(fleet, filter, view).find((g) => g.id === 'running');

    it('shows every running card by default and counts each place of the switch', () => {
      expect(running(undefined)?.cards.map((c) => c.id)).toEqual(['w', 'p', 's']);
      expect(running('all')?.running).toEqual({ all: 3, running: 2, paused: 1 });
    });

    it('keeps the cards at work, a stuck one too, or only the paused ones, waiting for a slot or not', () => {
      expect(running('running')?.cards.map((c) => c.id)).toEqual(['w', 's']);
      expect(running('paused')?.cards.map((c) => c.id)).toEqual(['p']);
      expect(running('paused')?.running).toEqual({ all: 3, running: 2, paused: 1 });
    });

    it('works under any filter that shows the Running group, and leaves the other groups alone', () => {
      expect(running('paused', 'running')?.cards.map((c) => c.id)).toEqual(['p']);
      expect(running('running', 'needs_you')?.running).toEqual({ all: 1, running: 1, paused: 0 });
      expect(listGroups(fleet, 'all', 'paused').find((g) => g.id === 'done')?.running).toBeUndefined();
    });

    it('keeps the Running heading when the switch leaves it empty, so it can be switched back', () => {
      const atWork = running('paused', 'needs_you');
      expect(atWork?.cards).toEqual([]);
      expect(atWork?.label).toBe('Running');
    });
  });
});

describe('moveSelection', () => {
  it('steps through the list and wraps round, starting at the first card', () => {
    expect(moveSelection(['a', 'b', 'c'], 'b', 1)).toBe('c');
    expect(moveSelection(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(moveSelection(['a', 'b', 'c'], 'a', -1)).toBe('c');
    expect(moveSelection(['a', 'b'], undefined, 1)).toBe('a');
    expect(moveSelection(['a', 'b'], 'gone', -1)).toBe('a');
    expect(moveSelection([], undefined, 1)).toBeUndefined();
  });
});

describe('a card’s look', () => {
  it('labels and colours why a card waits for review', () => {
    expect(reviewLabel(review('plan_edit'))).toBe('Plan change proposed');
    expect(reviewLabel(review('blocking_findings'))).toBe('Blocking findings');
    expect(cardTone(tile('x', 'needs_review', { review: review('blocking_findings') }))).toBe('bad');
    expect(cardTone(tile('x', 'needs_review', { review: review('task_failed') }))).toBe('bad');
    expect(cardTone(tile('x', 'running', { flag: 'paused' }))).toBe('warn');
    expect(cardTone(tile('x', 'backlog'))).toBeUndefined();
  });

  it('says a card made no changes, but blocking findings first', () => {
    const empty = tile('x', 'needs_review', { review: { ...review('chain_finished'), noChanges: true } });
    expect(cardBadges(empty)).toEqual([{ text: 'No changes made', tone: 'warn' }]);
    expect(cardTone(empty)).toBe('warn');
    expect(cardAction(empty)).toEqual({ kind: 'none' });
    expect(reviewLabel({ ...review('blocking_findings'), noChanges: true })).toBe('Blocking findings');
  });

  it('shows why it waits, its flag, the queue, where it came from and its kind of work', () => {
    const full = tile('x', 'ready', {
      queuePlace: 2,
      projectFull: true,
      review: review('resume_failed'),
      flag: 'looks_stuck',
      origin: { kind: 'webhook', label: 'build-failed' },
      work: 'general',
      pullRequestUrl: 'https://pr/1',
    });
    expect(cardBadges(full)).toEqual([
      { text: 'Task failed', tone: 'bad' },
      { text: 'Looks stuck', tone: 'warn' },
      { text: '#2 in line', tone: 'info' },
      { text: 'Project at limit', tone: 'warn' },
      { text: 'Webhook build-failed', tone: 'quiet' },
      { text: 'No repo', tone: 'quiet' },
      { text: 'Pull request', tone: 'quiet' },
    ]);
    expect(cardBadges(tile('x', 'backlog'))).toEqual([]);
    const prevention = tile('x', 'backlog', { origin: { kind: 'prevention', label: 'checker-browser-one-origin' } });
    expect(cardBadges(prevention)).toEqual([{ text: 'Prevention checker-browser-one-origin', tone: 'quiet' }]);
    const rulesCheck = tile('x', 'backlog', { origin: { kind: 'rules_check', label: '2 merged' } });
    expect(cardBadges(rulesCheck)).toEqual([{ text: 'Rule check 2 merged', tone: 'quiet' }]);
    const merged = tile('x', 'done', { pullRequestUrl: 'https://github.com/o/r/pull/1', pullRequestMerged: true });
    expect(cardBadges(merged)).toEqual([{ text: 'Merged', tone: 'quiet' }]);
    const discarded = tile('x', 'done', {
      chain: [
        { taskId: 'b', agent: 'builder', status: 'failed', failure: 'stopped_by_user' },
        { taskId: 'r', agent: 'reviewer', status: 'cancelled' },
      ],
    });
    expect(cardBadges(discarded)).toEqual([{ text: 'Discarded', tone: 'quiet' }]);
    const ticket = tile('x', 'backlog', { origin: { kind: 'ticket', label: '2' }, waitsOn: ['Store', 'Load'] });
    expect(cardBadges(ticket)).toEqual([
      { text: 'Ticket 2', tone: 'quiet' },
      { text: 'Waits for Store +1', tone: 'quiet' },
    ]);
    expect(cardBadges(tile('x', 'backlog', { waitsOn: ['Store'] }))).toEqual([
      { text: 'Waits for Store', tone: 'quiet' },
    ]);
  });

  it('says a Ready or Running card was started by its project, and stops saying so once it waits for you', () => {
    const started = { startedByProject: true } as const;
    expect(cardBadges(tile('x', 'ready', started))).toEqual([{ text: 'Started by project', tone: 'quiet' }]);
    expect(cardBadges(tile('x', 'running', started))).toEqual([{ text: 'Started by project', tone: 'quiet' }]);
    expect(cardBadges(tile('x', 'done', started))).toEqual([]);
  });

  it('puts run time, cost and age at its foot', () => {
    const at = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
    expect(cardFacts(tile('x', 'running', { runMs: 840_000, costUsd: 0.823, updatedAt: at(3) }), NOW)).toBe(
      '14m 00s · $0.82 · 3m ago',
    );
    expect(cardFacts(tile('x', 'done', { updatedAt: at(0) }), NOW)).toBe('— · now');
    expect([ago(at(125), NOW), ago(at(2 * 1440 + 5), NOW), ago('not a time', NOW)]).toEqual([
      '2h ago',
      '2d ago',
      'now',
    ]);
    expect(money(3)).toBe('$3.00');
  });
});

describe('canMerge', () => {
  it('is a Done card with a pull request not yet merged from the board', () => {
    const pr = { pullRequestUrl: 'https://github.com/o/r/pull/1' };
    expect(canMerge(tile('x', 'done', pr))).toBe(true);
    expect(canMerge(tile('x', 'done', { ...pr, pullRequestMerged: true }))).toBe(false);
    expect(canMerge(tile('x', 'needs_review', pr))).toBe(false);
    expect(canMerge(tile('x', 'done'))).toBe(false);
  });
});

describe('cardAction', () => {
  it('offers Move to Ready, Approve, Approve plan or Kill, and nothing for a failed task', () => {
    expect(cardAction(tile('x', 'backlog'))).toEqual({
      kind: 'ready',
      label: 'Move to Ready',
      busyLabel: 'Moving…',
      toast: 'Moved to Ready',
    });
    expect(cardAction(tile('x', 'needs_review', { review: review('chain_finished') }))).toEqual({
      kind: 'approve',
      label: 'Approve',
      busyLabel: 'Approving…',
      toast: 'Approved',
    });
    expect(cardAction(tile('x', 'needs_review', { review: review('plan_edit') }))).toMatchObject({
      kind: 'approve',
      toast: 'Plan edits applied',
    });
    expect(cardAction(tile('x', 'needs_review', { review: review('task_failed') }))).toEqual({ kind: 'none' });
    // A checkpoint needs a note, even when it also proposed plan edits.
    const checkpoint = { taskId: 't', worktreePath: '/wt', then: 'fresh' } as const;
    const atCheckpoint = { ...review('plan_edit'), checkpoint };
    expect(cardAction(tile('x', 'needs_review', { review: atCheckpoint }))).toEqual({ kind: 'none' });
    expect(cardAction(tile('x', 'running', { flag: 'looks_stuck' }))).toEqual({
      kind: 'kill',
      label: 'Kill',
      busyLabel: 'Killing…',
      toast: 'Killed',
    });
    expect(cardAction(tile('x', 'running'))).toEqual({ kind: 'none' });
    const pr = { pullRequestUrl: 'https://github.com/o/r/pull/1' };
    expect(cardAction(tile('x', 'done', pr))).toEqual({
      kind: 'merge',
      label: 'Merge PR',
      busyLabel: 'Merging…',
      toast: 'Pull request merged',
    });
    expect(cardAction(tile('x', 'done', { ...pr, pullRequestMerged: true }))).toEqual({ kind: 'none' });
    expect(cardAction(tile('x', 'done'))).toEqual({ kind: 'none' });
  });
});

describe('taskNote', () => {
  it('is the first line of what the handoff note says the task did', () => {
    const note = (done: string) => ({ handoffNote: { done, found: '', left: '', risks: '' } });
    expect(taskNote(note('\n  Added paging.\nAnd tests'))).toBe('Added paging.');
    expect(taskNote(note('  '))).toBeUndefined();
    expect(taskNote({})).toBeUndefined();
  });
});
