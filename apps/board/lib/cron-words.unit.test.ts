import { describe, expect, it } from 'vitest';
import { cronWords } from './cron-words';

describe('cronWords', () => {
  it('says which days and what time', () => {
    expect(cronWords('0 2 * * *')).toBe('Every day at 02:00');
    expect(cronWords('30 9 * * 1')).toBe('Mondays at 09:30');
    expect(cronWords('0 9 * * 1-5')).toBe('Weekdays at 09:00');
    expect(cronWords('0 10 * * 0,6')).toBe('Weekends at 10:00');
    expect(cronWords('0 10 * * 6,0')).toBe('Weekends at 10:00');
    expect(cronWords('0 9 * * 1,3,5')).toBe('Mon, Wed and Fri at 09:00');
    expect(cronWords('0 9 * * 7')).toBe('Sundays at 09:00');
    expect(cronWords('0 6 1 * *')).toBe('On day 1 of each month at 06:00');
    expect(cronWords('0 9,17 * * *')).toBe('Every day at 09:00 and 17:00');
  });

  it('says how often for repeating times', () => {
    expect(cronWords('0 8-20/4 * * 1-5')).toBe('Weekdays every 4 hours, 08:00–20:00');
    expect(cronWords('15 9-18/4 * * *')).toBe('Every 4 hours, 09:15–17:15');
    expect(cronWords('0 */6 * * *')).toBe('Every 6 hours');
    expect(cronWords('30 * * * *')).toBe('Every hour at :30');
    expect(cronWords('*/15 * * * *')).toBe('Every 15 minutes');
    expect(cronWords('* * * * *')).toBe('Every minute');
    expect(cronWords('*/5 * * * 1-5')).toBe('Weekdays every 5 minutes');
  });

  it('gives up on shapes it cannot say simply', () => {
    for (const cron of [
      'every day',
      '0 9 * 1 *',
      '0 9 1 * 1',
      '0 9 L * *',
      '0 9 * * 1-3',
      '0 9 * * 8',
      '*/5 9 * * *',
      '5-10 * * * *',
      '0 9-17 * * *',
    ]) {
      expect(cronWords(cron)).toBeUndefined();
    }
  });
});
