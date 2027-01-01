import { describe, expect, it } from 'vitest';
import type { Briefing, BriefingItem, BriefingSummaryView, RoutineView } from '@agent-board/events';
import {
  actionItem,
  briefingChips,
  briefingFacts,
  changeTag,
  hasUnread,
  itemGroups,
  listedBriefings,
  monthSpend,
  routineTimes,
  routinesBadge,
  wentWrong,
} from './routines';

const AT = new Date(2026, 11, 25, 9, 0).toISOString();

const row = (more: Partial<BriefingSummaryView> = {}): BriefingSummaryView => ({
  id: 'b',
  status: 'complete',
  madeAt: AT,
  summary: 'One review waits',
  needsYou: 1,
  ...more,
});

const routine = (...briefings: BriefingSummaryView[]): RoutineView => ({
  name: 'morning',
  monthSpendUsd: 0,
  briefings,
});

const item = (key: string) => ({ key, title: `Title of ${key}`, link: `https://acme.atlassian.net/browse/${key}` });

const briefing = (more: Partial<Briefing> = {}): Briefing => ({
  id: 'b',
  routine: 'morning',
  title: 'Morning',
  status: 'complete',
  startedAt: AT,
  madeAt: AT,
  summary: 'One review waits',
  needsYou: [],
  fyi: [],
  allClear: [],
  actions: [],
  notConnected: [],
  problems: [],
  ...more,
});

describe('routinesBadge', () => {
  it('counts each routine whose newest briefing is Unread and needs the user or Failed', () => {
    expect(routinesBadge([routine(row())])).toEqual({ count: 1, title: '1 briefing to read' });
    expect(routinesBadge([routine(row(), row()), routine(row({ status: 'failed', needsYou: 0 }))])).toEqual({
      count: 2,
      title: '2 briefings to read',
    });
  });

  it('leaves out one with nothing for the user, one already Read, and a routine with none', () => {
    const quiet = [row({ needsYou: 0 }), row({ needsYou: 0, status: 'partial' }), row({ readAt: AT })];
    expect(routinesBadge([...quiet.map((b) => routine(b)), routine()])).toBeUndefined();
  });

  it('stops counting an older unread one once a newer one exists', () => {
    expect(routinesBadge([routine(row({ needsYou: 0 }), row())])).toBeUndefined();
    expect(routinesBadge([routine(row({ readAt: AT }), row({ status: 'failed' }))])).toBeUndefined();
  });
});

describe('hasUnread', () => {
  it('sees any unread briefing, older ones too', () => {
    expect(hasUnread([routine(row({ readAt: AT }), row())])).toBe(true);
    expect(hasUnread([routine(row({ readAt: AT })), routine()])).toBe(false);
  });
});

describe('routineTimes', () => {
  const settings = { title: 'Morning', cron: '0 9 * * 1-5', instructions: 'i', model: 'sonnet', costLimitUsd: 1 };

  it('gives the schedule in words and the next time', () => {
    expect(routineTimes({ ...routine(), settings, nextRun: AT })).toEqual({
      when: 'Weekdays at 09:00',
      next: 'Fri 25 Dec, 09:00',
    });
  });

  it('shows a cron time it has no words for, and nothing for a file that cannot be used', () => {
    expect(routineTimes({ ...routine(), settings: { ...settings, cron: '0 9 1 1 *' } })).toEqual({ when: '0 9 1 1 *' });
    expect(routineTimes(routine())).toBeUndefined();
  });
});

describe('listedBriefings', () => {
  const nine = Array.from({ length: 9 }, (_, i) => row({ id: String(i) }));

  it('lists the newest seven, and every one on Show all', () => {
    expect(listedBriefings(nine, false)).toEqual({ shown: nine.slice(0, 7), more: 2 });
    expect(listedBriefings(nine, true)).toEqual({ shown: nine, more: 0 });
  });
});

describe('briefingChips', () => {
  it('marks Failed and Partial, then how many items need the user', () => {
    expect(briefingChips('complete', 0)).toEqual([]);
    expect(briefingChips('failed', 0)).toEqual([{ label: 'Failed', tone: 'bad' }]);
    expect(briefingChips('partial', 2)).toEqual([
      { label: 'Partial', tone: 'warn' },
      { label: 'Needs you: 2', tone: 'plan' },
    ]);
  });
});

describe('briefingFacts', () => {
  it('says when it was made and its cost, and that Run now made it when it was not due', () => {
    expect(briefingFacts({ madeAt: AT, dueAt: AT, costUsd: 0.21 })).toBe('Fri 25 Dec, 09:00 · $0.21');
    expect(briefingFacts({ madeAt: AT })).toBe('Fri 25 Dec, 09:00 · Run now');
  });
});

describe('monthSpend', () => {
  it('says what the routine cost this month, or that it cost nothing', () => {
    expect(monthSpend({ monthSpendUsd: 1.234 })).toBe('$1.23 spent this month');
    expect(monthSpend({ monthSpendUsd: 0 })).toBe('Nothing spent this month');
  });
});

describe('itemGroups', () => {
  it('puts Needs you first and leaves out empty groups', () => {
    const groups = itemGroups(
      briefing({ allClear: [item('A-3')], notChecked: [item('A-2')], needsYou: [item('A-1')] }),
    );
    expect(groups.map((g) => [g.title, g.items.length])).toEqual([
      ['Needs you', 1],
      ['Not checked', 1],
      ['All clear', 1],
    ]);
  });
});

describe('changeTag', () => {
  it('says what happened to an item, and for how many days it has waited', () => {
    const label = (change: BriefingItem['change']) => changeTag({ ...item('A-1'), ...(change && { change }) })?.label;
    expect(label({ kind: 'new' })).toBe('New');
    expect(label({ kind: 'still_open', days: 0 })).toBe('Still open (since today)');
    expect(label({ kind: 'still_open', days: 1 })).toBe('Still open (1 day)');
    expect(label({ kind: 'still_open', days: 3 })).toBe('Still open (3 days)');
    expect(label({ kind: 'resolved' })).toBe('Resolved');
    expect(label(undefined)).toBeUndefined();
  });
});

describe('actionItem', () => {
  it('finds the item an action is about in any group', () => {
    const made = briefing({ needsYou: [item('A-1')], fyi: [item('A-2')], allClear: [item('A-3')] });
    expect(actionItem(made, { text: 't', key: 'A-3', steps: [] })?.title).toBe('Title of A-3');
    expect(actionItem(made, { text: 't', key: 'A-9', steps: [] })).toBeUndefined();
    expect(actionItem(made, { text: 't', steps: [] })).toBeUndefined();
  });
});

describe('wentWrong', () => {
  it('lists each problem with its steps, without saying the summary again', () => {
    const problems = [
      { what: 'It took too long.', steps: ['Ask for less'] },
      { source: 'jira' as const, what: 'Jira refused the token.', steps: [] },
    ];
    expect(wentWrong(briefing({ status: 'failed', summary: 'It took too long.', problems }))).toEqual([
      { steps: ['Ask for less'] },
      { what: 'Jira refused the token.', steps: [] },
    ]);
  });

  it('leaves out a problem the summary says whole', () => {
    expect(wentWrong(briefing({ summary: 'Gone.', problems: [{ what: 'Gone.', steps: [] }] }))).toEqual([]);
  });
});
