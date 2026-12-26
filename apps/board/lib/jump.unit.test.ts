import { describe, expect, it } from 'vitest';
import type { AgentView, CardTileView, ProjectView, ScheduleView } from '@agent-board/events';
import {
  fuzzyMatch,
  hashPick,
  jumpGroups,
  jumpItems,
  markedPieces,
  onMac,
  opensJump,
  pickHref,
  type JumpSources,
} from './jump';

function tile(id: string, title: string, column: CardTileView['column'], extra: Partial<CardTileView> = {}) {
  const card: CardTileView = {
    id,
    title,
    column,
    work: 'repo',
    chain: [],
    costUsd: 0,
    costLimitUsd: 5,
    updatedAt: '2026-11-15T12:00:00.000Z',
    ...extra,
  };
  return card;
}

function project(id: string, name: string, more: Partial<ProjectView> = {}): ProjectView {
  return {
    id,
    name,
    description: '',
    folder: `/code/${id}`,
    archived: false,
    issues: { on: false, chain: 'build' },
    toolServers: [],
    toolchains: [],
    buildPerTask: false,
    services: [],
    readyAtOnce: [],
    review: { steps: [], strictness: 'normal' },
    cards: 0,
    openCards: 0,
    ...more,
  };
}

const agent = (name: string, summary: string): AgentView => ({
  name,
  summary,
  role: '',
  record: { tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 },
  runs: [],
  tools: [],
  web: false,
  servers: [],
  maxTurns: 1,
  timeLimitMinutes: 1,
});

const schedule: ScheduleView = {
  name: 'nightly-deps',
  cron: '0 2 * * *',
  title: 'Check deps',
  goal: 'List outdated packages',
  work: 'repo',
  nextRuns: [],
  cards: [],
};

const review = (reason: NonNullable<CardTileView['review']>['reason']) => ({ reason, summary: 's' });

const sources: JumpSources = {
  cards: [
    tile('f', 'Fix flaky e2e for schedules', 'needs_review', { review: review('chain_finished'), projectId: 'p1' }),
    tile('b', 'Dark mode toggle', 'backlog'),
    tile('s', 'Stuck refactor', 'running', { flag: 'looks_stuck' }),
    tile('c', 'Try the prototype', 'needs_review', { review: review('checkpoint') }),
    tile('d', 'Old work', 'done', { projectId: 'gone' }),
  ],
  projects: [
    project('p1', 'agent-dash', { cards: 1 }),
    project('p2', 'homepage', { cards: 3 }),
    project('p3', 'retired', { archived: true, cards: 2 }),
    project('p4', 'forgotten', { archived: true }),
  ],
  agents: [agent('builder', 'Builds what was decided')],
  schedules: [schedule],
};

const keys = (query: string) => jumpGroups(sources, query).map((g) => [g.label, g.items.map((i) => i.key)]);

describe('jumpItems', () => {
  const items = jumpItems(sources);
  const byKey = (key: string) => items.find((i) => i.key === key);

  it('lists each card with its project and column, opening its page', () => {
    expect(byKey('card:f')).toEqual({
      key: 'card:f',
      kind: 'card',
      label: 'Fix flaky e2e for schedules',
      detail: 'agent-dash · Needs review',
      target: { to: 'page', href: '/cards/f' },
    });
    expect(byKey('card:b')?.detail).toBe('Backlog');
    expect(byKey('card:d')?.detail).toBe('Done');
  });

  it('lists the projects the board can show, each picking itself on the Board', () => {
    expect(items.filter((i) => i.kind === 'project').map((i) => [i.label, i.detail])).toEqual([
      ['agent-dash', '1 card · show on the Board'],
      ['homepage', '3 cards · show on the Board'],
      ['retired (archived)', '2 cards · show on the Board'],
    ]);
    expect(byKey('project:p2')?.target).toEqual({ to: 'project', projectId: 'p2' });
  });

  it('lists agents and schedules, landing on them picked on their page', () => {
    expect(byKey('agent:builder')).toMatchObject({
      detail: 'Builds what was decided',
      target: { href: '/agents#builder' },
    });
    expect(byKey('schedule:nightly-deps')).toMatchObject({
      detail: 'Check deps',
      target: { href: '/schedules#schedule%3Anightly-deps' },
    });
  });

  it('lists every page, and the quick actions of the tiles but Kill, after New card', () => {
    expect(items.filter((i) => i.kind === 'page').map((i) => i.label)).toEqual([
      'Board',
      'Routines',
      'Archive',
      'Projects',
      'Fleet',
      'Stats',
      'Agents',
      'Schedules',
      'Settings',
      'Help',
    ]);
    expect(items.filter((i) => i.kind === 'action').map((i) => [i.label, i.detail, i.target])).toEqual([
      ['New card', 'Opens the new card form', { to: 'new_card' }],
      [
        'Approve: Fix flaky e2e for schedules',
        'Approves the card',
        { to: 'quick', action: 'approve', cardId: 'f', busyLabel: 'Approving…', titleAt: 9 },
      ],
      [
        'Move to Ready: Dark mode toggle',
        'Starts its chain',
        { to: 'quick', action: 'ready', cardId: 'b', busyLabel: 'Moving…', titleAt: 15 },
      ],
    ]);
  });

  it('offers Merge PR for a Done card whose pull request can merge', () => {
    const merging = tile('m', 'Ship it', 'done', { pullRequestUrl: 'https://github.com/o/r/pull/1' });
    const merge = jumpItems({ ...sources, cards: [merging] }).find((i) => i.key === 'merge:m');
    expect([merge?.label, merge?.detail]).toEqual(['Merge PR: Ship it', 'Merges its pull request']);
  });

  it('says that approving a plan edit accepts the edit, not the card', () => {
    const editing = tile('e', 'Plan it', 'needs_review', { review: review('plan_edit') });
    const approve = jumpItems({ ...sources, cards: [editing] }).find((i) => i.key === 'approve:e');
    expect([approve?.label, approve?.detail]).toEqual(['Approve plan: Plan it', 'Accepts its plan edits']);
  });
});

describe('jumpGroups', () => {
  it('shows what needs the user, then the pages and New card, while nothing is typed', () => {
    expect(keys('  ')).toEqual([
      ['Needs you', ['card:f', 'card:s', 'card:c']],
      [
        'Go to',
        [
          'page:board',
          'page:routines',
          'page:archive',
          'page:projects',
          'page:fleet',
          'page:stats',
          'page:agents',
          'page:schedules',
          'page:settings',
          'page:help',
          'new_card',
        ],
      ],
    ]);
    expect(jumpGroups(sources, '')[0]?.items[0]?.detail).toBe('agent-dash · waiting on you');
    expect(jumpGroups({ ...sources, cards: [] }, '').map((g) => g.label)).toEqual(['Go to']);
  });

  it('finds items by kind, best match first, with sloppy typing', () => {
    expect(keys('flky e2e')).toEqual([
      ['Cards', ['card:f']],
      ['Actions', ['approve:f']],
    ]);
    expect(keys('sched')).toEqual([
      ['Pages', ['page:schedules']],
      ['Cards', ['card:f']],
      ['Actions', ['approve:f']],
    ]);
    expect(keys('build')[0]).toEqual(['Agents', ['agent:builder']]);
    expect(keys('nightly')).toEqual([['Schedules', ['schedule:nightly-deps']]]);
    expect(keys('zzzz')).toEqual([]);
  });

  it('puts the kind holding the best match first, so the first row is the best match', () => {
    const loose = {
      ...sources,
      cards: [tile('l', 'Show agents list in sidebar', 'done'), tile('n', 'Add new card form templates', 'done')],
    };
    expect(jumpGroups(loose, 'agents')[0]?.items[0]?.key).toBe('page:agents');
    expect(jumpGroups(loose, 'new card')[0]?.items[0]?.key).toBe('new_card');
  });

  it("offers a card's action only when the query names the card, not for an action word alone", () => {
    const backlog = { ...sources, cards: [tile('a', 'Dark mode', 'backlog'), tile('b', 'Light mode', 'backlog')] };
    const actions = (query: string) => jumpGroups(backlog, query).find((g) => g.label === 'Actions')?.items;
    expect(actions('move')).toBeUndefined();
    expect(actions('move to ready')).toBeUndefined();
    expect(actions('move light')?.map((i) => i.key)).toEqual(['ready:b']);
    expect(actions('dark')?.map((i) => i.key)).toEqual(['ready:a']);
  });

  it('keeps a few of each kind', () => {
    const many = Array.from({ length: 9 }, (_, i) => tile(String(i), `Task ${String(i)}`, 'done'));
    const cards = jumpGroups({ ...sources, cards: many }, 'task')[0];
    expect(cards?.items).toHaveLength(6);
  });

  it('marks the characters the query matched', () => {
    const hit = jumpGroups(sources, 'dkmd')[0]?.items[0];
    expect(hit?.key).toBe('card:b');
    expect(markedPieces(hit?.label ?? '', hit?.marks ?? [])).toEqual([
      { text: 'D', marked: true },
      { text: 'ar', marked: false },
      { text: 'k', marked: true },
      { text: ' ', marked: false },
      { text: 'm', marked: true },
      { text: 'o', marked: false },
      { text: 'd', marked: true },
      { text: 'e toggle', marked: false },
    ]);
  });
});

describe('fuzzyMatch', () => {
  it('scores the query as one piece above scattered letters, a word start above the middle of one', () => {
    const whole = fuzzyMatch('Dark mode', 'mode');
    const inside = fuzzyMatch('Darkmode', 'mode');
    const scattered = fuzzyMatch('My own dear', 'mode');
    expect(whole?.marks).toEqual([5, 6, 7, 8]);
    expect((whole?.score ?? 0) > (inside?.score ?? 0)).toBe(true);
    expect((inside?.score ?? 0) > (scattered?.score ?? 0)).toBe(true);
  });

  it('scores letters next to each other, and at word starts, above letters apart', () => {
    const close = fuzzyMatch('abc xyz', 'abxy');
    const apart = fuzzyMatch('a-b-xay', 'abxy');
    expect(close?.marks).toEqual([0, 1, 4, 5]);
    expect((close?.score ?? 0) > (apart?.score ?? 0)).toBe(true);
    expect(fuzzyMatch('abc', 'abd')).toBeUndefined();
  });
});

describe('hash picks', () => {
  it('names what a page picks in its hash, and reads it back', () => {
    expect(pickHref('/schedules', 'schedule:a b')).toBe('/schedules#schedule%3Aa%20b');
    expect(hashPick('#schedule%3Aa%20b')).toBe('schedule:a b');
    expect(hashPick('builder')).toBe('builder');
    expect(hashPick('#')).toBeUndefined();
    expect(hashPick('')).toBeUndefined();
    expect(hashPick('#%E0%A4%A')).toBeUndefined();
  });
});

describe('opensJump', () => {
  it('opens on ⌘K on a Mac, leaving Ctrl+K to its text boxes', () => {
    expect(opensJump({ key: 'k', metaKey: true, ctrlKey: false }, true)).toBe(true);
    expect(opensJump({ key: 'k', metaKey: false, ctrlKey: true }, true)).toBe(false);
    expect(opensJump({ key: 'j', metaKey: true, ctrlKey: false }, true)).toBe(false);
  });

  it('opens on Ctrl+K elsewhere', () => {
    expect(opensJump({ key: 'K', metaKey: false, ctrlKey: true }, false)).toBe(true);
    expect(opensJump({ key: 'k', metaKey: true, ctrlKey: false }, false)).toBe(false);
    expect(opensJump({ key: 'k', metaKey: false, ctrlKey: false }, false)).toBe(false);
  });

  it('tells an Apple system from its user agent', () => {
    expect(onMac('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(true);
    expect(onMac('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);
  });
});
