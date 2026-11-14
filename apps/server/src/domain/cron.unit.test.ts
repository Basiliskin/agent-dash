import { describe, expect, it } from 'vitest';
import { cronMatches, latestRun, nextRun, parseCron, runsWithin } from './cron.js';

// Local times, so the tests read the same in every time zone. November 16, 2026 is a Monday.
const at = (day: number, hour: number, minute = 0, month = 11): Date => new Date(2026, month - 1, day, hour, minute);

describe('parseCron', () => {
  it('reads numbers, stars, ranges, lists and steps', () => {
    const cron = parseCron(' */15 9-17/4 1,15 * 1-5 ');
    expect([...cron.minutes]).toEqual([0, 15, 30, 45]);
    expect([...cron.hours]).toEqual([9, 13, 17]);
    expect([...cron.days]).toEqual([1, 15]);
    expect(cron.months.size).toBe(12);
    expect([...cron.weekdays]).toEqual([1, 2, 3, 4, 5]);
    expect([...parseCron('5/20 * * * *').minutes]).toEqual([5, 25, 45]);
  });

  it('reads 7 as Sunday, and knows when day of month or day of week is unrestricted', () => {
    expect([...parseCron('0 0 * * 7').weekdays]).toEqual([0]);
    expect(parseCron('0 0 * * *')).toMatchObject({ anyDay: true, anyWeekday: true });
    expect(parseCron('0 0 1 * 0-6')).toMatchObject({ anyDay: false, anyWeekday: true });
  });

  it('refuses the wrong number of fields and values it cannot read', () => {
    expect(() => parseCron('0 9 * *')).toThrow('needs five fields');
    for (const text of ['60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8']) {
      expect(() => parseCron(text)).toThrow('out of');
    }
    for (const text of ['a * * * *', '5-1 * * * *', '*/0 * * * *', '1/2/3 * * * *', '- * * * *', ', * * * *']) {
      expect(() => parseCron(text)).toThrow('out of');
    }
  });
});

describe('cronMatches', () => {
  it('matches the minute, hour and month, and a day by date, by weekday, or either when both are set', () => {
    expect(cronMatches(parseCron('0 9 * * 1'), at(16, 9))).toBe(true);
    expect(cronMatches(parseCron('0 9 * * 1'), at(16, 9, 1))).toBe(false);
    expect(cronMatches(parseCron('0 9 * * 1'), at(16, 10))).toBe(false);
    expect(cronMatches(parseCron('0 9 * * 1'), at(17, 9))).toBe(false);
    expect(cronMatches(parseCron('0 9 16 * *'), at(16, 9))).toBe(true);
    expect(cronMatches(parseCron('0 9 16 * *'), at(17, 9))).toBe(false);
    expect(cronMatches(parseCron('0 9 * 12 *'), at(16, 9))).toBe(false);
    const either = parseCron('0 9 20 * 1');
    expect([cronMatches(either, at(16, 9)), cronMatches(either, at(20, 9)), cronMatches(either, at(17, 9))]).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe('latestRun', () => {
  const mondays = parseCron('0 9 * * 1');

  it('finds the latest included minute after `after` and no later than now', () => {
    expect(latestRun(mondays, at(16, 8), at(16, 11, 30))).toEqual(at(16, 9));
    expect(latestRun(mondays, at(16, 9), at(16, 11, 30))).toBeUndefined();
    expect(latestRun(mondays, at(10, 0), at(23, 9))).toEqual(at(23, 9));
  });
});

describe('nextRun', () => {
  it('finds the first included minute after the given time, or none within a year', () => {
    expect(nextRun(parseCron('0 9 * * 1'), at(16, 9))).toEqual(at(23, 9));
    expect(nextRun(parseCron('30 * * * *'), at(16, 9, 30, 11))).toEqual(at(16, 10, 30));
    expect(nextRun(parseCron('0 0 31 2 *'), at(16, 9))).toBeUndefined();
  });
});

describe('runsWithin', () => {
  it('lists the included minutes after the start, up to and including the end, at most the given number', () => {
    const daily = parseCron('0 9 * * *');
    expect(runsWithin(daily, at(16, 9), at(18, 9), 10)).toEqual([at(17, 9), at(18, 9)]);
    expect(runsWithin(daily, at(16, 9), at(20, 9), 2)).toEqual([at(17, 9), at(18, 9)]);
    expect(runsWithin(parseCron('0 0 31 2 *'), at(16, 9), at(20, 9), 5)).toEqual([]);
  });
});
