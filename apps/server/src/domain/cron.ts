import { DomainError } from './card.js';

/** A five-field cron time (minute, hour, day of month, month, day of week), read in the server's time zone. */
export interface Cron {
  readonly minutes: ReadonlySet<number>;
  readonly hours: ReadonlySet<number>;
  readonly days: ReadonlySet<number>;
  readonly months: ReadonlySet<number>;
  /** 0 is Sunday; 7 is read as 0. */
  readonly weekdays: ReadonlySet<number>;
  /** Day of month and day of week were both `*`-like: as in cron, a restricted one alone decides the day. */
  readonly anyDay: boolean;
  readonly anyWeekday: boolean;
}

interface Field {
  readonly name: string;
  readonly min: number;
  readonly max: number;
}

const MINUTE: Field = { name: 'minute', min: 0, max: 59 };
const HOUR: Field = { name: 'hour', min: 0, max: 23 };
const DAY: Field = { name: 'day of month', min: 1, max: 31 };
const MONTH: Field = { name: 'month', min: 1, max: 12 };
const WEEKDAY: Field = { name: 'day of week', min: 0, max: 7 };

const MINUTE_MS = 60_000;

/** Reads `0 9 * * 1`-style text: numbers, `*`, ranges `a-b`, lists `a,b` and steps `*\/n` or `a-b/n`. */
export function parseCron(text: string): Cron {
  const match = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/.exec(text.trim());
  if (!match) throw new DomainError(`"${text}" needs five fields: minute hour day month weekday`);
  const [, minute, hour, day, month, weekday] = match as unknown as [string, string, string, string, string, string];
  const days = readField(day, DAY, text);
  const weekdays = new Set([...readField(weekday, WEEKDAY, text)].map((d) => d % 7));
  return {
    minutes: readField(minute, MINUTE, text),
    hours: readField(hour, HOUR, text),
    days,
    months: readField(month, MONTH, text),
    weekdays,
    anyDay: days.size === 31,
    anyWeekday: weekdays.size === 7,
  };
}

function readField(part: string, field: Field, text: string): Set<number> {
  const values = new Set<number>();
  for (const item of part.split(',')) {
    const [range = '', step, extra] = item.split('/');
    const every = step === undefined ? 1 : number(step);
    const [low, high] = bounds(range, field, step !== undefined);
    // Written so that NaN, from text that is not a number, fails it too.
    const inRange = low >= field.min && high <= field.max && low <= high && every >= 1;
    if (extra !== undefined || !inRange) {
      throw new DomainError(`"${text}" has a ${field.name} out of ${String(field.min)}-${String(field.max)}: ${item}`);
    }
    for (let value = low; value <= high; value += every) values.add(value);
  }
  return values;
}

/** A range's ends; a single number with a step runs to the field's end, as in cron. */
function bounds(range: string, field: Field, stepped: boolean): [number, number] {
  if (range === '*') return [field.min, field.max];
  const [low = '', high] = range.split('-');
  if (high !== undefined) return [number(low), number(high)];
  return [number(low), stepped ? field.max : number(low)];
}

/** A whole number, or NaN, which every bounds check refuses. */
function number(text: string): number {
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

/** Whether the cron time includes this minute. */
export function cronMatches(cron: Cron, at: Date): boolean {
  if (!cron.minutes.has(at.getMinutes()) || !cron.hours.has(at.getHours())) return false;
  if (!cron.months.has(at.getMonth() + 1)) return false;
  const day = cron.days.has(at.getDate());
  const weekday = cron.weekdays.has(at.getDay());
  if (cron.anyDay) return weekday;
  if (cron.anyWeekday) return day;
  return day || weekday;
}

function startOfMinute(at: Date): number {
  return Math.floor(at.getTime() / MINUTE_MS) * MINUTE_MS;
}

/** The latest minute the cron time includes that is after `after` and no later than `now`. */
export function latestRun(cron: Cron, after: Date, now: Date): Date | undefined {
  for (let t = startOfMinute(now); t > after.getTime(); t -= MINUTE_MS) {
    if (cronMatches(cron, new Date(t))) return new Date(t);
  }
  return undefined;
}

/** How far ahead `nextRun` looks: a little over a year, so a yearly time is always found. */
const LOOK_AHEAD_MS = 367 * 24 * 60 * MINUTE_MS;

/** The first minute after `after` that the cron time includes, within a year; undefined for one like 31 February. */
export function nextRun(cron: Cron, after: Date): Date | undefined {
  const end = after.getTime() + LOOK_AHEAD_MS;
  for (let t = startOfMinute(after) + MINUTE_MS; t <= end; t += MINUTE_MS) {
    if (cronMatches(cron, new Date(t))) return new Date(t);
  }
  return undefined;
}

/** Every minute after `after`, up to and including `until`, that the cron time includes; at most `max` of them. */
export function runsWithin(cron: Cron, after: Date, until: Date, max: number): Date[] {
  const runs: Date[] = [];
  for (let t = startOfMinute(after) + MINUTE_MS; t <= until.getTime() && runs.length < max; t += MINUTE_MS) {
    if (cronMatches(cron, new Date(t))) runs.push(new Date(t));
  }
  return runs;
}
