import { describe, expect, it } from 'vitest';
import { formatRunTime, scheduleRow } from './schedules';

// Local times, so the tests read the same in every time zone. November 16, 2026 is a Monday.
const local = (day: number, hour: number, minute: number): string =>
  new Date(2026, 10, day, hour, minute).toISOString();

describe('formatRunTime', () => {
  it('shows the weekday, date, month and time in the viewer’s clock', () => {
    expect(formatRunTime(local(16, 9, 5))).toBe('Mon 16 Nov, 09:05');
    expect(formatRunTime(local(22, 18, 30))).toBe('Sun 22 Nov, 18:30');
  });
});

describe('scheduleRow', () => {
  const base = { name: 'weekly', cron: '0 9 * * 1', title: 'Check deps', work: 'repo' } as const;

  it('says what each run makes and when the next one is', () => {
    expect(scheduleRow({ ...base, template: 'build', nextRunAt: local(16, 9, 0), lastCardId: 'c1' })).toEqual({
      name: 'weekly',
      cron: '0 9 * * 1',
      makes: '“Check deps”, template build, this repo',
      next: 'Mon 16 Nov, 09:00',
      lastCardId: 'c1',
    });
    expect(scheduleRow({ ...base, work: 'general', agent: 'investigator' }).makes).toBe(
      '“Check deps”, investigator, no repo',
    );
    expect(scheduleRow(base)).toMatchObject({ makes: '“Check deps”, builder, this repo', next: 'Never' });
  });

  it('shows why a schedule cannot run, and nothing it would make when its file is unreadable', () => {
    expect(scheduleRow({ name: 'broken', cron: '', title: '', work: 'repo', problem: 'needs "cron"' })).toEqual({
      name: 'broken',
      cron: '',
      makes: '',
      next: 'Never',
      problem: 'needs "cron"',
    });
  });
});
