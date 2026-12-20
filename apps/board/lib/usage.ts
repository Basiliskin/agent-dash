import type { CapacityView, IsoTimestamp } from '@agent-board/events';
import { duration } from './fleet';

/** How a plan usage meter is coloured: fine, getting full or ahead of pace, or at the hold. */
type UsageLevel = 'ok' | 'warn' | 'bad';

/** One plan usage window, ready to draw as a bar. Shares are 0 to 100. */
export interface UsageMeter {
  readonly label: 'Session' | 'Weekly';
  readonly percent: number;
  /** Where usage would be if it were spread evenly over the window; absent when the reset time is unknown. */
  readonly pacePercent?: number;
  /** Where new starts wait; only the five-hour window holds them. */
  readonly holdPercent?: number;
  /** Such as "72% · resets in 1h 10m · ahead of pace". */
  readonly words: string;
  readonly level: UsageLevel;
}

/** The plan usage strip on top of every page. */
export interface UsageStrip {
  readonly meters: readonly UsageMeter[];
  readonly held: boolean;
}

const FIVE_HOURS_MS = 5 * 60 * 60_000;
const WEEK_MS = 7 * 24 * 60 * 60_000;
/** A share used at which a meter turns to a warning, before it reaches the hold. */
const FULLISH = 0.7;
/** How far ahead of an even pace a window may run, as a share, before its meter warns. */
const FAR_AHEAD = 0.25;
/** Within this share of an even pace, usage is "on pace". */
const ON_PACE = 0.1;

interface Window {
  readonly label: UsageMeter['label'];
  readonly used: number;
  readonly resetsAt: IsoTimestamp | undefined;
  readonly lengthMs: number;
  readonly hold: number | undefined;
}

function percent(share: number): number {
  return Math.round(Math.min(1, Math.max(0, share)) * 100);
}

/** How far through its window usage is, 0 to 1, or undefined when the reset time is unknown. */
function elapsed(window: Window, now: Date): number | undefined {
  if (window.resetsAt === undefined) return undefined;
  const left = Date.parse(window.resetsAt) - now.getTime();
  return Math.min(1, Math.max(0, 1 - left / window.lengthMs));
}

function paceWords(used: number, pace: number): string {
  if (used - pace > ON_PACE) return 'ahead of pace';
  if (pace - used > ON_PACE) return 'under pace';
  return 'on pace';
}

function resetWords(resetsAt: IsoTimestamp, now: Date): string {
  const left = Date.parse(resetsAt) - now.getTime();
  return left > 0 ? `resets in ${duration(left)}` : 'has reset';
}

function level(window: Window, pace: number | undefined, held: boolean): UsageLevel {
  if (held || window.used >= (window.hold ?? 1)) return 'bad';
  if (window.used >= FULLISH || (pace !== undefined && window.used - pace > FAR_AHEAD)) return 'warn';
  return 'ok';
}

function meter(window: Window, now: Date, held: boolean): UsageMeter {
  const pace = elapsed(window, now);
  const words = [`${String(percent(window.used))}%`];
  if (window.resetsAt !== undefined) words.push(resetWords(window.resetsAt, now));
  if (pace !== undefined && pace < 1) words.push(paceWords(window.used, pace));
  return {
    label: window.label,
    percent: percent(window.used),
    ...(pace === undefined ? {} : { pacePercent: percent(pace) }),
    ...(window.hold === undefined ? {} : { holdPercent: percent(window.hold) }),
    words: words.join(' · '),
    level: level(window, pace, held),
  };
}

/**
 * The five-hour session and the weekly window as meters, each with how full it is, when it resets and whether usage
 * runs ahead of an even pace; undefined until a session has reported plan usage.
 */
export function usageStrip(capacity: CapacityView, now: Date): UsageStrip | undefined {
  const held = capacity.heldForUsage;
  const meters = [
    ...(capacity.fiveHourUtilization === undefined
      ? []
      : [
          meter(
            {
              label: 'Session',
              used: capacity.fiveHourUtilization,
              resetsAt: capacity.fiveHourResetsAt,
              lengthMs: FIVE_HOURS_MS,
              hold: capacity.usageHold,
            },
            now,
            held,
          ),
        ]),
    ...(capacity.sevenDayUtilization === undefined
      ? []
      : [
          meter(
            {
              label: 'Weekly',
              used: capacity.sevenDayUtilization,
              resetsAt: capacity.sevenDayResetsAt,
              lengthMs: WEEK_MS,
              hold: undefined,
            },
            now,
            false,
          ),
        ]),
  ];
  return meters.length === 0 ? undefined : { meters, held };
}
