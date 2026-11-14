/** Weekday names by cron number; 7 is Sunday again. */
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const isNumber = (field: string) => /^\d+$/.test(field);

function clock(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function joined(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${String(items.at(-1))}`;
}

/** The weekday field in words: "Weekdays", "Weekends", "Mondays", "Mon, Wed and Fri". */
function weekdays(dow: string): string | undefined {
  if (dow === '1-5') return 'Weekdays';
  if (dow === '0,6' || dow === '6,0') return 'Weekends';
  const days = dow.split(',');
  if (!days.every((d) => isNumber(d) && Number(d) <= 7)) return undefined;
  const names = days.map((d) => String(DAY_NAMES[Number(d)]));
  return names.length === 1 ? `${String(names[0])}s` : joined(names.map((n) => n.slice(0, 3)));
}

/** Which days it runs: every day, some weekdays, or one day of each month. */
function dayWords(dom: string, dow: string): string | undefined {
  if (dom === '*') return dow === '*' ? 'Every day' : weekdays(dow);
  return dow === '*' && isNumber(dom) ? `On day ${dom} of each month` : undefined;
}

/** Every N hours between two hours, like "8-20/4": the first and last run it makes. */
function hourSteps(minute: number, hour: string): string | undefined {
  const match = /^(\d+)-(\d+)\/(\d+)$/.exec(hour);
  if (!match) return undefined;
  const [from, to, step] = match.slice(1).map(Number) as [number, number, number];
  const last = from + Math.floor((to - from) / step) * step;
  return `every ${String(step)} hours, ${clock(from, minute)}–${clock(last, minute)}`;
}

/** When in the day it runs, for a fixed minute. */
function atMinute(minute: number, hour: string): string | undefined {
  if (hour === '*') return `every hour at :${String(minute).padStart(2, '0')}`;
  const hours = hour.split(',');
  if (hours.every(isNumber)) return `at ${joined(hours.map((h) => clock(Number(h), minute)))}`;
  const every = /^\*\/(\d+)$/.exec(hour);
  return every ? `every ${String(every[1])} hours` : hourSteps(minute, hour);
}

/** When in the day it runs. */
function timeWords(minute: string, hour: string): string | undefined {
  if (isNumber(minute)) return atMinute(Number(minute), hour);
  if (hour !== '*') return undefined;
  if (minute === '*') return 'every minute';
  const every = /^\*\/(\d+)$/.exec(minute);
  return every ? `every ${String(every[1])} minutes` : undefined;
}

/**
 * A five-field cron time in words, like "Weekdays every 4 hours, 08:00–20:00" for "0 8-20/4 * * 1-5"; undefined when
 * it is not one of the common shapes, so the page shows the cron itself.
 */
export function cronWords(cron: string): string | undefined {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return undefined;
  const [minute, hour, dom, month, dow] = fields as [string, string, string, string, string];
  const days = month === '*' ? dayWords(dom, dow) : undefined;
  const times = timeWords(minute, hour);
  if (days === undefined || times === undefined) return undefined;
  if (days === 'Every day' && times.startsWith('every')) return times.charAt(0).toUpperCase() + times.slice(1);
  return `${days} ${times}`;
}
