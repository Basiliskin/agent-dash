import { describe, expect, it } from 'vitest';
import { SERVER, USER } from './card.js';
import { context } from './fixtures.test.js';
import { cutOffBriefing } from './briefing.js';
import {
  briefingMade,
  briefingSpendUsd,
  decideRoutine,
  monthStart,
  readBriefings,
  skipBriefing,
  startBriefing,
} from './routine-runs.js';
import { readRoutine } from './routines.js';

// Local times, so the tests read the same in every time zone. November 16, 2026 is a Monday.
const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 10, day, hour, minute);
const routine = readRoutine('morning', { cron: '0 9 * * *', title: 'Morning', instructions: 'Reviews' });
const run = { routine: 'morning', handledAt: at(15, 9).toISOString() };
const start = { briefingId: 'b1', title: 'Morning', startedAt: at(15, 9).toISOString() };
const due = at(16, 9).toISOString();

describe('decideRoutine', () => {
  it('fires a new routine only in the minutes after its time', () => {
    expect(decideRoutine(routine, undefined, at(16, 9, 1))).toEqual({ kind: 'run', dueAt: due });
    expect(decideRoutine(routine, undefined, at(16, 11))).toEqual({ kind: 'none' });
  });

  it('makes up a missed time once, and skips one while the previous briefing is being made', () => {
    expect(decideRoutine(routine, run, at(16, 20))).toEqual({ kind: 'run', dueAt: due });
    expect(decideRoutine(routine, { ...run, handledAt: due }, at(16, 20))).toEqual({ kind: 'none' });
    expect(decideRoutine(routine, { ...run, making: start }, at(16, 9))).toEqual({ kind: 'skip', dueAt: due });
  });
});

describe('startBriefing', () => {
  it('records a due start by the server, and Run now by the user, which covers earlier times', () => {
    const byTime = startBriefing(routine, run, due, context());
    expect(byTime.run).toEqual({ routine: 'morning', handledAt: due, making: byTime.start });
    expect(byTime.events).toMatchObject([{ type: 'routine.started', actor: SERVER, dueAt: due, briefingId: 'id-1' }]);

    const byUser = startBriefing(routine, undefined, undefined, context());
    expect(byUser.run?.handledAt).toBe(context().at);
    expect(byUser.events[0]).toMatchObject({ actor: USER });
    expect(byUser.events[0]).not.toHaveProperty('dueAt');
  });

  it('refuses a second briefing while one is being made', () => {
    expect(() => startBriefing(routine, { ...run, making: start }, undefined, context())).toThrow('still being made');
  });
});

describe('the changes to a routine’s run', () => {
  it('records a skip, and keeps the briefing being made', () => {
    const change = skipBriefing({ ...run, making: start }, due, context());
    expect(change.run).toEqual({ routine: 'morning', handledAt: due, making: start });
    expect(change.events).toMatchObject([{ type: 'routine.skipped', dueAt: due, actor: SERVER }]);
  });

  it('records the made briefing whole, and ends the making', () => {
    const briefing = cutOffBriefing('morning', start, due);
    const change = briefingMade({ ...run, making: start }, briefing, context());
    expect(change).toMatchObject({ run, briefings: [briefing], events: [{ type: 'briefing.made', briefing }] });
    expect(change.run).not.toHaveProperty('making');
  });

  it('marks only Unread briefings Read, each with its event', () => {
    const unread = cutOffBriefing('morning', start, due);
    const change = readBriefings([unread, { ...unread, id: 'b2', readAt: due }], context());
    expect(change.briefings).toEqual([{ ...unread, readAt: context().at }]);
    expect(change.events).toMatchObject([{ type: 'briefing.read', briefingId: 'b1', actor: USER }]);
  });
});

describe('monthStart', () => {
  it('is the first midnight of the month, in local time', () => {
    const november = new Date(2026, 10, 1).toISOString();
    expect(monthStart(at(16, 9).toISOString())).toBe(november);
    expect(monthStart(november)).toBe(november);
    expect(monthStart(at(30, 23, 59).toISOString())).toBe(november);
  });
});

describe('briefingSpendUsd', () => {
  it('adds up what each made briefing cost, and counts one without a cost as nothing', () => {
    const made = [0.25, undefined, 0.5].map((costUsd) => {
      const briefing = cutOffBriefing('morning', start, due);
      const event = { id: 'e', type: 'briefing.made', at: due, routine: 'morning', actor: SERVER } as const;
      return { ...event, briefing: costUsd === undefined ? briefing : { ...briefing, costUsd } };
    });
    expect(briefingSpendUsd(made)).toBe(0.75);
    expect(briefingSpendUsd([])).toBe(0);
  });
});
