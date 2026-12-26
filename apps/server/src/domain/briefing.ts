import type { Briefing, BriefingItem, BriefingProblem, BriefingSource, IsoTimestamp } from '@agent-board/events';
import { readBriefingAnswer, sourceOf, type BriefingAnswer } from './briefing-answer.js';
import { countChanges, trackItems, type BriefingGroups } from './briefing-tracking.js';
import type { BriefingStart } from './routine-runs.js';
import type { Routine } from './routines.js';

export const SOURCE_NAMES: Readonly<Record<BriefingSource, string>> = { github: 'GitHub', jira: 'Jira' };

/** The accounts a routine can read now, and why the others cannot be: not set up, or set up and broken. */
export interface SourceCheck {
  readonly connected: readonly BriefingSource[];
  readonly notConnected: readonly BriefingProblem[];
  readonly failed: readonly BriefingProblem[];
}

/** How the agent's session ended. */
export type BriefingSession =
  | {
      readonly kind: 'answered';
      readonly text: string;
      readonly costUsd?: number;
      /** Sources whose tools the session never got, such as Jira when Atlassian refuses the token. */
      readonly failed: readonly BriefingProblem[];
    }
  | {
      readonly kind: 'failed';
      readonly reason: 'cost_limit' | 'turn_limit' | 'time_limit' | 'not_started' | 'error';
      readonly message: string;
      readonly costUsd?: number;
    };

type Names = Pick<Routine, 'name' | 'costLimitUsd'>;

const NOTHING = { needsYou: [], fyi: [], allClear: [], actions: [] };
const NO_CHECK: SourceCheck = { connected: [], notConnected: [], failed: [] };

/**
 * The briefing of a finished session, or of none when no source could be read. Its status follows from what is missing,
 * and its items are tagged against the previous briefing.
 */
export function briefingOf(
  routine: Names,
  start: BriefingStart,
  run: {
    readonly sources: SourceCheck;
    readonly session?: BriefingSession;
    /** The routine's last successful briefing; absent when everything is New. */
    readonly previous?: Briefing;
  },
  madeAt: IsoTimestamp,
): Briefing {
  const { sources, session } = run;
  if (session === undefined) return failed(routine.name, start, { sources, problem: noSource(sources) }, madeAt);
  const cost = session.costUsd === undefined ? {} : { costUsd: session.costUsd };
  if (session.kind === 'failed') {
    return { ...failed(routine.name, start, { sources, problem: sessionProblem(routine, session) }, madeAt), ...cost };
  }
  const answer = readAnswer(session.text);
  if ('unreadable' in answer) {
    return { ...failed(routine.name, start, { sources, problem: answer.unreadable }, madeAt), ...cost };
  }
  const { read, problems: told, ...given } = answer;
  const broken = [...sources.failed, ...session.failed];
  const content = { ...given, ...itemsFrom(availableSources(sources, session.failed), given) };
  // The board already told these, a source never set up under `notConnected`: the agent naming one too adds nothing.
  const known = sourcesOf([...sources.notConnected, ...broken]);
  const problems = [...broken, ...told.filter((p) => p.source === undefined || !known.has(p.source))];
  const unread = new Set([...sourcesOf(broken), ...[...sourcesOf(told)].filter((source) => !read.has(source))]);
  const status = statusOf(sources, unread, problems);
  const made = { ...base(routine.name, start, sources, madeAt), ...content, problems, status, ...cost };
  if (status === 'failed') return { ...made, summary: wentWrong(problems) };
  const items = trackItems(content, run.previous, { fullyRead: fullyRead(sources, problems), madeAt });
  const counts = countChanges(items);
  return { ...made, ...items, summary: counts === '' ? content.summary : `${counts}. ${content.summary}` };
}

/** The briefing of a run the server found cut off: it stopped while the briefing was being made. */
export function cutOffBriefing(routine: string, start: BriefingStart, madeAt: IsoTimestamp): Briefing {
  const problem = {
    what: 'The briefing was cut off, most likely because the board stopped while it was being made.',
    steps: ['Press Run now to make it again, or wait for its next time.'],
  };
  return failed(routine, start, { sources: NO_CHECK, problem }, madeAt);
}

function base(routine: string, start: BriefingStart, sources: SourceCheck, madeAt: IsoTimestamp) {
  const { briefingId, ...rest } = start;
  return { id: briefingId, routine, ...rest, madeAt, notConnected: [...sources.notConnected] };
}

function failed(
  routine: string,
  start: BriefingStart,
  { sources, problem }: { sources: SourceCheck; problem: BriefingProblem },
  madeAt: IsoTimestamp,
): Briefing {
  const problems = [problem, ...sources.failed];
  return { ...base(routine, start, sources, madeAt), ...NOTHING, status: 'failed', summary: problem.what, problems };
}

function readAnswer(text: string): BriefingAnswer | { unreadable: BriefingProblem } {
  try {
    return readBriefingAnswer(text);
  } catch (error) {
    const what = `The agent's answer did not follow the briefing layout: ${(error as Error).message}.`;
    const again = 'Press Run now to try again.';
    return { unreadable: { what, steps: [again, "If it happens again, make the routine's instructions simpler."] } };
  }
}

function sourcesOf(problems: readonly BriefingProblem[]): Set<BriefingSource> {
  return new Set(problems.flatMap(({ source }) => source ?? []));
}

/** The sources the agent could look at: connected, and not known to be broken before its session or in it. */
export function availableSources(
  { connected, failed }: SourceCheck,
  failedInSession: readonly BriefingProblem[] = [],
): Set<BriefingSource> {
  const broken = sourcesOf([...failed, ...failedInSession]);
  return new Set(connected.filter((source) => !broken.has(source)));
}

/** The agent's items without those of a source it could not look at: whatever it says of them is a guess. */
function itemsFrom(
  available: ReadonlySet<BriefingSource>,
  { needsYou, fyi, allClear }: BriefingGroups,
): BriefingGroups {
  const known = (items: readonly BriefingItem[]) => items.filter((item) => available.has(sourceOf(item)));
  return { needsYou: known(needsYou), fyi: known(fyi), allClear: known(allClear) };
}

/** The sources read with nothing missing. A problem about no source may be about any of them. */
function fullyRead(sources: SourceCheck, problems: readonly BriefingProblem[]): Set<BriefingSource> {
  if (problems.some((p) => p.source === undefined)) return new Set();
  const broken = sourcesOf(problems);
  return new Set(sources.connected.filter((source) => !broken.has(source)));
}

/** Failed when no connected source could be read; Partial when anything is missing. */
function statusOf(
  sources: SourceCheck,
  unread: ReadonlySet<BriefingSource>,
  problems: readonly BriefingProblem[],
): Briefing['status'] {
  if (sources.connected.every((source) => unread.has(source))) return 'failed';
  return problems.length > 0 ? 'partial' : 'complete';
}

/**
 * The summary of a briefing whose agent answered but read nothing, in a line: each source's first problem. The agent's
 * own summary may say all is well.
 */
function wentWrong(problems: readonly BriefingProblem[]): string {
  const first = new Map<BriefingSource, string>();
  for (const { source, what } of problems) {
    if (source === undefined || first.has(source)) continue;
    const name = SOURCE_NAMES[source];
    first.set(source, what.includes(name) ? what : `${name} could not be read: ${what}`);
  }
  return [...first.values()].join(' ').replaceAll(/\s+/g, ' ');
}

function noSource(sources: SourceCheck): BriefingProblem {
  if (sources.failed.length > 0) {
    return { what: 'No connected account could be read.', steps: ['Fix the accounts below, then press Run now.'] };
  }
  return {
    what: 'No account is connected, so there was nothing to read.',
    steps: ['Connect GitHub, Jira or both, as described below, then press Run now.'],
  };
}

function sessionProblem(
  { name, costLimitUsd }: Names,
  session: Extract<BriefingSession, { kind: 'failed' }>,
): BriefingProblem {
  const less = `Ask for less in the "instructions" of routines/${name}.json, such as fewer repos or projects.`;
  const again = 'Press Run now to try again.';
  switch (session.reason) {
    case 'cost_limit':
      return {
        what: `It reached its cost limit of $${String(costLimitUsd)} before it finished.`,
        steps: [less, `Or raise "costLimitUsd" in routines/${name}.json.`, again],
      };
    case 'turn_limit':
      return { what: 'It took too many turns, so it was stopped before it finished.', steps: [less, again] };
    case 'time_limit':
      return { what: 'It took too long, so it was stopped before it finished.', steps: [less, again] };
    case 'not_started':
      return {
        what: `Claude Code could not be started: ${session.message}`,
        steps: ['Run claude --version in a terminal, and install Claude Code if it fails.', again],
      };
    case 'error':
      return {
        what: `Claude Code stopped with an error: ${session.message}`,
        steps: [
          'Run claude in a terminal to check that it is signed in and has plan usage left.',
          `Check that the "model" in routines/${name}.json, if set, is one you can use.`,
          again,
        ],
      };
  }
}
