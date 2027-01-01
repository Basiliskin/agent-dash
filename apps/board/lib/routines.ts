import type {
  Briefing,
  BriefingAction,
  BriefingItem,
  BriefingProblem,
  BriefingStatus,
  BriefingSummaryView,
  RoutineView,
} from '@agent-board/events';
import { money } from './board';
import { cronWords } from './cron-words';
import { formatRunTime } from './schedules';

/** Whether the routine's newest briefing is Unread and has a Needs you item or is Failed; older ones never count. */
function wantsReading({ briefings }: RoutineView): boolean {
  const newest = briefings[0];
  if (newest === undefined || newest.readAt !== undefined) return false;
  return newest.needsYou > 0 || newest.status === 'failed';
}

/** The sidebar's badge on Routines: how many, and what they are in words; none when nothing wants reading. */
export function routinesBadge(routines: readonly RoutineView[]): { count: number; title: string } | undefined {
  const count = routines.filter(wantsReading).length;
  if (count === 0) return undefined;
  return { count, title: count === 1 ? '1 briefing to read' : `${String(count)} briefings to read` };
}

/** Whether Mark all read has anything to mark. */
export function hasUnread(routines: readonly RoutineView[]): boolean {
  return routines.some((r) => r.briefings.some((b) => b.readAt === undefined));
}

/** When a routine makes a briefing: its schedule in words, and its next time; nothing for a file that cannot be used. */
export function routineTimes({ settings, nextRun }: RoutineView): { when: string; next?: string } | undefined {
  if (settings === undefined) return undefined;
  const when = cronWords(settings.cron) ?? settings.cron;
  return { when, ...(nextRun === undefined ? {} : { next: formatRunTime(nextRun) }) };
}

/** How many briefings a routine lists before Show all. */
const LISTED = 7;

/** The briefings a routine lists, newest first, and how many more Show all brings. */
export function listedBriefings(
  briefings: readonly BriefingSummaryView[],
  all: boolean,
): { shown: readonly BriefingSummaryView[]; more: number } {
  const shown = all ? briefings : briefings.slice(0, LISTED);
  return { shown, more: briefings.length - shown.length };
}

interface Chip {
  readonly label: string;
  readonly tone: 'bad' | 'warn' | 'plan' | 'info' | 'ok' | 'quiet';
}

const STATUS_CHIPS: Readonly<Record<BriefingStatus, readonly Chip[]>> = {
  complete: [],
  partial: [{ label: 'Partial', tone: 'warn' }],
  failed: [{ label: 'Failed', tone: 'bad' }],
};

/** What stands out about a briefing: Failed or Partial, then how many items need the user. */
export function briefingChips(status: BriefingStatus, needsYou: number): readonly Chip[] {
  const chips = STATUS_CHIPS[status];
  return needsYou === 0 ? chips : [...chips, { label: `Needs you: ${String(needsYou)}`, tone: 'plan' }];
}

/** When a briefing was made, `how` when it was not at its time (Run now, or a trial), and what it cost when its session said. */
export function briefingFacts(
  { madeAt, dueAt, costUsd }: Pick<Briefing, 'madeAt' | 'dueAt' | 'costUsd'>,
  how = 'Run now',
): string {
  return [
    formatRunTime(madeAt),
    ...(dueAt === undefined ? [how] : []),
    ...(costUsd === undefined ? [] : [money(costUsd)]),
  ].join(' · ');
}

/** What a routine's briefings cost this month, in words. */
export function monthSpend({ monthSpendUsd }: Pick<RoutineView, 'monthSpendUsd'>): string {
  return monthSpendUsd === 0 ? 'Nothing spent this month' : `${money(monthSpendUsd)} spent this month`;
}

/** What happened to an item since the last successful briefing; nothing for one with no tag. */
export function changeTag({ change }: BriefingItem): Chip | undefined {
  switch (change?.kind) {
    case 'new':
      return { label: 'New', tone: 'info' };
    case 'still_open':
      return { label: `Still open (${daysOpen(change.days)})`, tone: 'quiet' };
    case 'resolved':
      return { label: 'Resolved', tone: 'ok' };
    case undefined:
      return undefined;
  }
}

function daysOpen(days: number): string {
  if (days === 0) return 'since today';
  return days === 1 ? '1 day' : `${String(days)} days`;
}

/** The groups that hold something, Needs you first. */
export function itemGroups(briefing: Briefing): { title: string; items: readonly BriefingItem[] }[] {
  return [
    { title: 'Needs you', items: briefing.needsYou },
    { title: 'FYI', items: briefing.fyi },
    { title: 'Not checked', items: briefing.notChecked ?? [] },
    { title: 'All clear', items: briefing.allClear },
  ].filter((group) => group.items.length > 0);
}

/** The item a suggested action is about, when the briefing lists it. */
export function actionItem(briefing: Briefing, action: BriefingAction): BriefingItem | undefined {
  return itemGroups(briefing)
    .flatMap((group) => group.items)
    .find((item) => item.key === action.key);
}

/** What went wrong, each with its fix steps; `what` is left out where the summary on top already says it. */
export function wentWrong({ problems, summary }: Briefing): { what?: string; steps: readonly string[] }[] {
  return problems
    .map(({ what, steps }: BriefingProblem) => (what === summary ? { steps } : { what, steps }))
    .filter((problem) => 'what' in problem || problem.steps.length > 0);
}
