import { describe, expect, it } from 'vitest';
import type { CardSummaryView, ChainStepView } from '@agent-board/events';
import { newAlerts, notificationsOn } from './alerts';

const card = (column: CardSummaryView['column'], chain: ChainStepView[] = [], extra = {}): CardSummaryView => ({
  id: 'c',
  title: 'Add route',
  column,
  chain,
  ...extra,
});
const step = (status: ChainStepView['status'], failure?: ChainStepView['failure']): ChainStepView => ({
  taskId: 't',
  agent: 'builder',
  status,
  ...(failure ? { failure } : {}),
});

describe('newAlerts', () => {
  it('stays quiet on the first load and when nothing changed', () => {
    expect(newAlerts(undefined, [card('needs_review')])).toEqual([]);
    expect(newAlerts([card('needs_review')], [card('needs_review')])).toEqual([]);
  });

  it('alerts once when a task starts looking stuck', () => {
    const stuck = card('running', [], { flag: 'looks_stuck' });
    expect(newAlerts([card('running')], [stuck])).toEqual([{ cardId: 'c', title: 'Looks stuck', body: 'Add route' }]);
    expect(newAlerts([stuck], [stuck])).toEqual([]);
  });

  it('says why a card arrived in Needs review', () => {
    const before = [card('running')];
    const titles = (chain: ChainStepView[]) => newAlerts(before, [card('needs_review', chain)]).map((a) => a.title);
    expect(titles([step('done')])).toEqual(['Waiting for your review']);
    expect(titles([step('failed', 'session_error'), step('pending')])).toEqual(['Task failed: builder']);
    expect(titles([step('done'), step('failed', 'cost_limit')])).toEqual(['Card cost limit reached']);
    expect(newAlerts([], [card('needs_review')])).toHaveLength(1);
  });
});

describe('notificationsOn', () => {
  it('needs the browser’s permission and the user’s switch', () => {
    expect(notificationsOn('granted', false)).toBe(true);
    expect(notificationsOn('granted', true)).toBe(false);
    expect(notificationsOn('default', false)).toBe(false);
    expect(notificationsOn(undefined, false)).toBe(false);
  });
});
