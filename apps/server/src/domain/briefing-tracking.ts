import type { Briefing, BriefingItem, BriefingSource, IsoTimestamp } from '@agent-board/events';
import { sourceOf } from './briefing-answer.js';

export type BriefingGroups = Pick<Briefing, 'needsYou' | 'fyi' | 'allClear'>;

const DAY_MS = 86_400_000;

/**
 * The briefing a routine's next one is compared with: its last that did not fail. None when that one was made from
 * other instructions, so everything is New.
 */
export function lastSuccessful(
  newestFirst: readonly Briefing[],
  routine: { readonly name: string; readonly instructions: string },
): Briefing | undefined {
  const last = newestFirst.find((b) => b.routine === routine.name && b.status !== 'failed');
  return last?.instructions === routine.instructions ? last : undefined;
}

/** What a briefing left waiting: its Needs you and FYI items, and those it could not check. */
export function waitingItems({ needsYou, fyi, notChecked = [] }: Briefing): BriefingItem[] {
  return [...needsYou, ...fyi, ...notChecked];
}

/**
 * Tags each item by its key against the previous briefing. An item that was waiting and is now all clear, or gone, is
 * Resolved; one that is gone while its source could not be fully read is not checked, and keeps its age. An all clear
 * item the previous briefing had as all clear too gets no tag: nothing about it changed, and nothing waits.
 */
export function trackItems(
  answer: BriefingGroups,
  previous: Briefing | undefined,
  { fullyRead, madeAt }: { readonly fullyRead: ReadonlySet<BriefingSource>; readonly madeAt: IsoTimestamp },
): BriefingGroups & Pick<Briefing, 'notChecked'> {
  const waited = new Map<string, BriefingItem & { since: IsoTimestamp }>();
  if (previous !== undefined) {
    // An item from before items were tracked is as old as its briefing.
    for (const item of waitingItems(previous)) {
      waited.set(idOf(item), { ...item, since: item.since ?? previous.madeAt });
    }
  }
  const wasClear = new Set(previous?.allClear.map(idOf));
  const seen = new Set<string>();
  // An item the agent put in two groups stays in the more pressing one.
  const once = (items: readonly BriefingItem[]) =>
    items.filter((item) => !seen.has(idOf(item)) && seen.add(idOf(item)));
  const asNew = (item: BriefingItem): BriefingItem => ({ ...item, since: madeAt, change: { kind: 'new' } });
  const open = (item: BriefingItem): BriefingItem => {
    const since = waited.get(idOf(item))?.since;
    if (since === undefined) return asNew(item);
    return { ...item, since, change: { kind: 'still_open', days: daysBetween(since, madeAt) } };
  };
  const clear = (item: BriefingItem): BriefingItem => {
    const since = waited.get(idOf(item))?.since;
    if (since !== undefined) return { ...item, since, change: { kind: 'resolved' } };
    return wasClear.has(idOf(item)) ? item : asNew(item);
  };
  const needsYou = once(answer.needsYou).map(open);
  const fyi = once(answer.fyi).map(open);
  const allClear = once(answer.allClear).map(clear);

  const gone = [...waited].filter(([id]) => !seen.has(id)).map(([, item]) => item);
  const resolved = gone
    .filter((item) => fullyRead.has(sourceOf(item)))
    .map(({ key, title, link, since }): BriefingItem => ({
      ...{ key, title, link, since },
      note: 'No longer among what this routine watches.',
      change: { kind: 'resolved' },
    }));
  const notChecked = gone
    .filter((item) => !fullyRead.has(sourceOf(item)))
    .map(({ key, title, link, since, note }): BriefingItem => ({
      ...{ key, title, link, since },
      ...(note === undefined ? {} : { note }),
    }));
  return {
    ...{ needsYou, fyi, allClear: [...allClear, ...resolved] },
    ...(notChecked.length === 0 ? {} : { notChecked }),
  };
}

/** The counts of what changed, such as "2 new, 1 resolved, 3 still waiting"; empty when there is nothing to count. */
export function countChanges({
  needsYou,
  fyi,
  allClear,
  notChecked = [],
}: BriefingGroups & Pick<Briefing, 'notChecked'>): string {
  const kinds = [...needsYou, ...fyi, ...allClear].map((item) => item.change?.kind);
  const count = (kind: string) => kinds.filter((k) => k === kind).length;
  const counts: [number, string][] = [
    [count('new'), 'new'],
    [count('resolved'), 'resolved'],
    [count('still_open'), 'still waiting'],
    [notChecked.length, 'not checked'],
  ];
  return counts.flatMap(([n, label]) => (n === 0 ? [] : [`${String(n)} ${label}`])).join(', ');
}

/** GitHub's addresses, and so its items' keys, read the same in any case. */
function idOf({ key }: BriefingItem): string {
  return key.toLowerCase();
}

/** Calendar days in the server's time zone, so a daily briefing a few seconds early still counts a day. */
function daysBetween(from: IsoTimestamp, to: IsoTimestamp): number {
  const day = (at: IsoTimestamp) => {
    const date = new Date(at);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return (day(to) - day(from)) / DAY_MS;
}
