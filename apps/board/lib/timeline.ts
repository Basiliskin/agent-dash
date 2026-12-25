import type { Attachment, TaskView, TraceEntryView } from '@agent-board/events';
import { money } from './board';
import { duration } from './fleet';
import { traceTime } from './trace';

/** The send-back that started a run: who sent it, after whose run, and the comment the work went back with. */
export interface SendBack {
  readonly at: string;
  readonly by: 'Auto' | 'you';
  /** The agent whose run ended last before the send-back, such as the reviewer whose findings went back. */
  readonly after?: string;
  readonly comment: string;
  readonly attachments?: Attachment[];
}

/** One run of a task: from its start or a send-back to its handoff, failure or kill, question rounds included. */
export interface Run {
  /** Unique on the card: the task's id and the run's number. */
  readonly key: string;
  readonly taskId: string;
  readonly agent: string;
  /** 1 for the task's first run. */
  readonly number: number;
  readonly startedAt: string;
  readonly endedAt?: string;
  /** How it began, as the trace says: "Started on task/b", "Sent back into its own session". */
  readonly how: string;
  readonly state: 'running' | 'finished' | 'failed';
  /** How it ended, as the trace says: "Finished: …", "Failed: …", "Stopped by you". */
  readonly ending?: string;
  readonly sentBack?: SendBack;
  /** What happened during it worth reading: questions, answers, pauses. */
  readonly notes: readonly TraceEntryView[];
  readonly turns: number;
  readonly durationMs: number;
  readonly costUsd: number;
}

type TimelineItem =
  { readonly kind: 'run'; readonly run: Run } | { readonly kind: 'note'; readonly entry: TraceEntryView };

/** A card's story in time order: its runs, the send-backs between them, the card's own events, and who runs next. */
export interface CardTimeline {
  readonly items: readonly TimelineItem[];
  /** The agents of the tasks still waiting to run, in chain order. */
  readonly next: readonly string[];
}

type Building = { -readonly [K in keyof Run]: Run[K] } & { notes: TraceEntryView[] };

const STARTS = new Set(['task.started', 'task.reopened']);
const ENDS: Record<string, Run['state']> = {
  'task.finished': 'finished',
  'task.failed': 'failed',
  'task.killed': 'failed',
};
/** Task events that only say the session went on: left to the full trace. */
const QUIET = new Set([
  'task.tool_servers_picked',
  'task.service_created',
  'task.service_dropped',
  'task.held',
  'task.resumed',
  'task.resume_requested',
]);

interface State {
  readonly items: TimelineItem[];
  readonly runs: Building[];
  pending?: SendBack;
  /** The agent whose run ended last. */
  lastEnded?: string;
}

/**
 * Groups a card's trace into runs. A run is cut at `task.started` and `task.reopened`, not at sessions: a send-back
 * usually goes on in the task's own session. A send-back (`card.rejected`) goes on the run it started; a session's
 * result counts toward its task's latest run.
 */
export function cardTimeline(
  trace: readonly TraceEntryView[],
  tasks: readonly Pick<TaskView, 'agent' | 'status'>[],
): CardTimeline {
  const state: State = { items: [], runs: [] };
  for (const entry of trace) place(state, entry);
  return { items: state.items, next: tasks.filter((t) => t.status === 'pending').map((t) => t.agent) };
}

function place(state: State, entry: TraceEntryView): void {
  if (entry.type === 'card.rejected') {
    state.pending = sendBackOf(entry, state.lastEnded);
    return;
  }
  const latest = state.runs.findLast((r) => r.taskId === entry.taskId);
  if (entry.taskId !== undefined && STARTS.has(entry.type)) {
    state.items.push({ kind: 'run', run: startRun(state, entry, entry.taskId, latest) });
  } else if (entry.type === 'session.result') {
    if (latest) addResult(latest, entry);
  } else if (latest?.state === 'running') {
    if (duringRun(latest, entry)) state.lastEnded = latest.agent;
  } else if (!QUIET.has(entry.type)) {
    state.items.push({ kind: 'note', entry });
  }
}

function sendBackOf(entry: TraceEntryView, after: string | undefined): SendBack {
  return {
    at: entry.at,
    by: entry.auto === true ? 'Auto' : 'you',
    ...(after === undefined ? {} : { after }),
    comment: entry.comment ?? entry.text,
    ...(entry.attachments ? { attachments: entry.attachments } : {}),
  };
}

function startRun(state: State, entry: TraceEntryView, taskId: string, latest: Building | undefined): Building {
  const number = (latest?.number ?? 0) + 1;
  const sentBack = entry.type === 'task.reopened' ? state.pending : undefined;
  if (sentBack) delete state.pending;
  const run: Building = {
    key: `${taskId}-${String(number)}`,
    taskId,
    agent: entry.agent ?? '',
    number,
    startedAt: entry.at,
    how: entry.text,
    state: 'running',
    ...(sentBack ? { sentBack } : {}),
    notes: [],
    turns: 0,
    durationMs: 0,
    costUsd: 0,
  };
  state.runs.push(run);
  return run;
}

function addResult(run: Building, entry: TraceEntryView): void {
  run.turns += entry.turns ?? 0;
  run.durationMs += entry.durationMs ?? 0;
  run.costUsd += entry.costUsd ?? 0;
}

/** Ends the run or notes the entry on it; true when the run ended. */
function duringRun(run: Building, entry: TraceEntryView): boolean {
  const ended = ENDS[entry.type];
  if (ended) {
    run.state = ended;
    run.endedAt = entry.at;
    run.ending = entry.text;
    return true;
  }
  if (!QUIET.has(entry.type)) run.notes.push(entry);
  return false;
}

/** A run in a few words for its heading's side: "12 turns · 3m 5s · $1.20"; empty before its session reported. */
export function runStats(run: Pick<Run, 'turns' | 'durationMs' | 'costUsd'>): string {
  const parts = [
    run.turns > 0 ? `${String(run.turns)} turns` : undefined,
    run.durationMs > 0 ? duration(run.durationMs) : undefined,
    run.costUsd > 0 ? money(run.costUsd) : undefined,
  ];
  return parts.filter((p) => p !== undefined).join(' · ');
}

/** "↩ Auto sent it back to the builder, after the reviewer". */
export function sendBackHeading(sendBack: SendBack, to: string): string {
  const after = sendBack.after === undefined || sendBack.after === to ? '' : `, after the ${sendBack.after}`;
  return `↩ ${sendBack.by} sent it back to the ${to}${after}`;
}

/** "security-reviewer, then design-reviewer". */
export function nextLine(next: readonly string[]): string {
  return next.join(', then ');
}

/** The runs of one task, in order. */
export function runsOf(timeline: CardTimeline, taskId: string): Run[] {
  return timeline.items.flatMap((item) => (item.kind === 'run' && item.run.taskId === taskId ? [item.run] : []));
}

/** A task's session turns, newest first, with a divider under each run's turns where that run starts. */
export type TurnOrDivider<T> =
  { readonly kind: 'turn'; readonly turn: T } | { readonly kind: 'divider'; readonly run: Run };

/**
 * Puts a divider below the turns of each run, so the Session tab shows where a send-back started a run. A turn
 * belongs to the last run that started at or before it. A task that ran once gets no dividers, and a run with no
 * turns shown (another session's, or filtered out) gets none either.
 */
export function withRunDividers<T extends { readonly start: number }>(
  turns: readonly T[],
  runs: readonly Run[],
): TurnOrDivider<T>[] {
  if (runs.length < 2) return turns.map((turn) => ({ kind: 'turn', turn }));
  const runOf = (turn: T): Run | undefined => runs.findLast((r) => Date.parse(r.startedAt) <= turn.start) ?? runs[0];
  return turns.flatMap((turn, i) => {
    const run = runOf(turn);
    const next = turns[i + 1];
    const last = next === undefined || runOf(next) !== run;
    return last && run
      ? [
          { kind: 'turn', turn },
          { kind: 'divider', run },
        ]
      : [{ kind: 'turn', turn }];
  });
}

/** A divider's heading: "↩ Run 2 · 02:44:10 PM" for a send-back, "Run 1 · 02:02:00 PM" otherwise. */
export function dividerTitle(run: Pick<Run, 'number' | 'startedAt' | 'sentBack'>, locale?: string): string {
  return `${run.sentBack ? '↩ ' : ''}Run ${String(run.number)} · ${traceTime({ at: run.startedAt }, locale)}`;
}
