import type { ScheduleView } from '@agent-board/events';

/** Three-letter names, read by index: weekday 0 is Sunday, month 0 is January. */
const WEEKDAYS = 'SunMonTueWedThuFriSat';
const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';

/** One schedule as the Schedules page shows it. */
export interface ScheduleRow {
  readonly name: string;
  readonly cron: string;
  /** What each run makes: the card's title, its chain and where it works. */
  readonly makes: string;
  readonly next: string;
  readonly lastCardId?: string;
  readonly problem?: string;
}

/** A time in the viewer's own clock, like "Mon 16 Nov, 09:00". */
export function formatRunTime(iso: string): string {
  const at = new Date(iso);
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return `${short(WEEKDAYS, at.getDay())} ${String(at.getDate())} ${short(MONTHS, at.getMonth())}, ${time}`;
}

function short(names: string, index: number): string {
  return names.slice(index * 3, index * 3 + 3);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function scheduleRow(view: ScheduleView): ScheduleRow {
  const chain = view.template ? `template ${view.template}` : (view.agent ?? 'builder');
  const where = view.work === 'general' ? 'no repo' : 'this repo';
  return {
    name: view.name,
    cron: view.cron,
    makes: view.title === '' ? '' : `“${view.title}”, ${chain}, ${where}`,
    next: view.nextRunAt ? formatRunTime(view.nextRunAt) : 'Never',
    ...(view.lastCardId ? { lastCardId: view.lastCardId } : {}),
    ...(view.problem ? { problem: view.problem } : {}),
  };
}
