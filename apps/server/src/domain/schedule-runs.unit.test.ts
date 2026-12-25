import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, SERVER, type Card } from './card.js';
import { parseCron } from './cron.js';
import { backlogCard, context } from './fixtures.test.js';
import { CATCH_UP_MS, decideRun, dueRun, FIRST_RUN_MS, skipRun } from './schedule-runs.js';

// Local times, so the tests read the same in every time zone. November 16, 2026 is a Monday.
const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 10, day, hour, minute);
const MONDAYS = parseCron('0 9 * * 1');

function scheduledCard(dueAt: Date, column: 'ready' | 'done' = 'done', name = 'weekly'): Card {
  const made = createCard(
    {
      title: 'Check deps',
      goal: 'List outdated packages',
      work: { kind: 'general' },
      tasks: [{ agent: 'investigator', title: 'Check deps' }],
      scheduledRun: { schedule: name, dueAt: dueAt.toISOString() },
    },
    context(),
  );
  const ready = moveCardToReady(made.card, context(), SERVER).card;
  return column === 'done' ? { ...ready, column: 'done' } : ready;
}

describe('decideRun', () => {
  it('runs a schedule with no cards only when its time came in the last minutes', () => {
    expect(decideRun('weekly', MONDAYS, [], at(16, 9, 1))).toEqual({
      kind: 'run',
      dueAt: at(16, 9).toISOString(),
    });
    expect(decideRun('weekly', MONDAYS, [], at(16, 9, 5))).toEqual({ kind: 'none' });
    expect(FIRST_RUN_MS).toBe(120_000);
  });

  it('catches up once on a run missed within a day, and never on older ones', () => {
    const lastWeek = [scheduledCard(at(9, 9))];
    expect(decideRun('weekly', MONDAYS, lastWeek, at(16, 11))).toEqual({
      kind: 'run',
      dueAt: at(16, 9).toISOString(),
    });
    expect(decideRun('weekly', MONDAYS, lastWeek, at(17, 10))).toEqual({ kind: 'none' });
    expect(CATCH_UP_MS).toBe(86_400_000);
  });

  it('does nothing once the due run made a card, and ignores other schedules’ cards', () => {
    expect(decideRun('weekly', MONDAYS, [scheduledCard(at(16, 9))], at(16, 9, 30))).toEqual({ kind: 'none' });
    const other = [scheduledCard(at(9, 9), 'ready', 'other'), backlogCard()];
    expect(decideRun('weekly', MONDAYS, other, at(16, 9, 1))).toMatchObject({ kind: 'run' });
  });

  it('skips while the schedule’s previous card is not Done, once per due run', () => {
    const open = scheduledCard(at(9, 9), 'ready');
    const decision = decideRun('weekly', MONDAYS, [open], at(16, 9));
    expect(decision).toEqual({ kind: 'skip', dueAt: at(16, 9).toISOString(), openCard: open });
    const skipped = skipRun(open, at(16, 9).toISOString(), context()).card;
    expect(decideRun('weekly', MONDAYS, [skipped], at(16, 12))).toEqual({ kind: 'none' });
  });

  it('is never held back by a deleted card, whose run still counts as handled', () => {
    const open = scheduledCard(at(9, 9), 'ready');
    const deleted: Card = { ...open, column: 'backlog', away: { kind: 'deleted', at: at(9, 10).toISOString() } };
    expect(decideRun('weekly', MONDAYS, [deleted], at(16, 9, 1))).toEqual({
      kind: 'run',
      dueAt: at(16, 9).toISOString(),
    });
    expect(
      decideRun(
        'weekly',
        MONDAYS,
        [{ ...deleted, schedule: { name: 'weekly', dueAt: at(16, 9).toISOString() } }],
        at(16, 9, 30),
      ),
    ).toEqual({ kind: 'none' });
  });
});

describe('dueRun', () => {
  it('gives the latest time not dealt with yet', () => {
    expect(dueRun(MONDAYS, [], at(16, 11))).toBe(at(16, 9).toISOString());
    expect(dueRun(MONDAYS, [at(16, 9).toISOString()], at(16, 11))).toBeUndefined();
    expect(dueRun(MONDAYS, undefined, at(16, 11))).toBeUndefined();
  });
});

describe('skipRun', () => {
  it('records the skipped run on the open card, with its event', () => {
    const open = scheduledCard(at(9, 9), 'ready');
    const change = skipRun(open, at(16, 9).toISOString(), context());
    expect(change.card.schedule).toEqual({
      name: 'weekly',
      dueAt: at(9, 9).toISOString(),
      skippedAt: at(16, 9).toISOString(),
    });
    expect(change.events).toEqual([
      expect.objectContaining({
        type: 'card.schedule_skipped',
        cardId: open.id,
        actor: SERVER,
        schedule: 'weekly',
        dueAt: at(16, 9).toISOString(),
      }),
    ]);
  });

  it('refuses a card no schedule made', () => {
    expect(() => skipRun(backlogCard(), at(16, 9).toISOString(), context())).toThrow('was not made by a schedule');
  });
});

describe('a scheduled card', () => {
  it('is created and moved to Ready by the server, and remembers its run', () => {
    const made = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'general' },
        tasks: [{ agent: 'builder', title: 'T' }],
        scheduledRun: { schedule: 'weekly', dueAt: 'D' },
      },
      context(),
    );
    expect(made.card.schedule).toEqual({ name: 'weekly', dueAt: 'D' });
    expect(made.events[0]).toMatchObject({ actor: SERVER, scheduledRun: { schedule: 'weekly', dueAt: 'D' } });
    expect(moveCardToReady(made.card, context(), SERVER).events[0]).toMatchObject({ actor: SERVER });
  });
});
