import { describe, expect, it } from 'vitest';
import type { CardSummaryView, ChainStepView, LessonView } from '@agent-board/events';
import { newAlerts, newLessonAlerts, notificationsOn, playsSound } from './alerts';

const card = (column: CardSummaryView['column'], chain: ChainStepView[] = [], extra = {}): CardSummaryView => ({
  id: 'c',
  title: 'Add route',
  column,
  work: 'repo',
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

  it('waits for Auto: no alert while Auto answers the card, one once it leaves the stop to the user', () => {
    const answering = { ...card('needs_review'), auto: { on: true, pending: { reply: 'Approve', dueAt: 'x' } } };
    const undone = { ...card('needs_review'), auto: { on: true, held: 'You pressed Undo' } };
    expect(newAlerts([card('running')], [answering])).toEqual([]);
    expect(newAlerts([answering], [undone]).map((a) => a.title)).toEqual(['Waiting for your review']);
  });

  it('says why a card arrived in Needs review', () => {
    const before = [card('running')];
    const titles = (chain: ChainStepView[]) => newAlerts(before, [card('needs_review', chain)]).map((a) => a.title);
    expect(titles([step('done')])).toEqual(['Waiting for your review']);
    expect(titles([step('failed', 'session_error'), step('pending')])).toEqual(['Task failed: builder']);
    expect(titles([step('done'), step('failed', 'cost_limit')])).toEqual(['Card cost limit reached']);
    expect(titles([step('failed', 'task_cost_limit')])).toEqual(['Task cost limit reached: builder']);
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

describe('playsSound', () => {
  it('plays when a card came to need the user, unless the sound is switched off', () => {
    const alerts = newAlerts([card('running')], [card('needs_review')]);
    expect(playsSound(alerts, false)).toBe(true);
    expect(playsSound(alerts, true)).toBe(false);
    expect(playsSound([], false)).toBe(false);
  });
});

describe('newLessonAlerts', () => {
  const lesson = (id: string, status: LessonView['status']): LessonView => ({
    id,
    agent: 'builder',
    cardId: 'c',
    cardTitle: 'Add route',
    comment: 'Run the tests',
    status,
    requestedAt: '2026-11-13T10:00:00.000Z',
  });

  it('stays quiet on the first load, while drafting, and for lessons already decided', () => {
    expect(newLessonAlerts(undefined, [lesson('l', 'proposed')])).toEqual([]);
    expect(newLessonAlerts([lesson('l', 'drafting')], [lesson('l', 'drafting')])).toEqual([]);
    expect(newLessonAlerts([lesson('l', 'proposed')], [lesson('l', 'proposed')])).toEqual([]);
    expect(newLessonAlerts([lesson('l', 'proposed')], [lesson('l', 'accepted')])).toEqual([]);
  });

  it('alerts when a draft becomes ready, pointing at the Agents page', () => {
    expect(newLessonAlerts([lesson('l', 'drafting')], [lesson('l', 'proposed')])).toEqual([
      { cardId: 'c', title: 'Lesson ready for builder', body: 'Add route', href: '/agents' },
    ]);
    expect(newLessonAlerts([], [lesson('m', 'no_change'), lesson('n', 'draft_failed')]).map((a) => a.title)).toEqual([
      'No lesson for builder',
      'Lesson draft failed for builder',
    ]);
  });
});
