import type { Briefing, BriefingId, BriefingMade, IsoTimestamp, RoutineEvent } from '@agent-board/events';
import { SERVER, USER, type EventContext } from './card.js';
import { parseCron } from './cron.js';
import { DomainError } from './domain-error.js';
import { routineSettings, type Routine } from './routines.js';
import { dueRun } from './schedule-runs.js';

/** The briefing being made now. */
export interface BriefingStart {
  readonly briefingId: BriefingId;
  readonly title: string;
  /** The routine's instructions when it started; absent in one started before they were kept. */
  readonly instructions?: string;
  readonly startedAt: IsoTimestamp;
  /** Absent for Run now. */
  readonly dueAt?: IsoTimestamp;
}

/** Where a routine stands: the last time it was due and dealt with, and the briefing being made, if one is. */
export interface RoutineRun {
  readonly routine: string;
  /** Times up to here are dealt with: made, skipped, or covered by Run now. */
  readonly handledAt: IsoTimestamp;
  readonly making?: BriefingStart;
}

/** New state of routines and briefings, with the events that explain it. Saved together or not at all. */
export interface RoutineChange {
  readonly run?: RoutineRun;
  readonly briefings?: readonly Briefing[];
  readonly events: readonly RoutineEvent[];
}

/** What to do about a routine now: nothing, make its briefing, or skip as its previous one is still being made. */
export type RoutineDecision =
  { readonly kind: 'none' } | { readonly kind: 'run' | 'skip'; readonly dueAt: IsoTimestamp };

/** Decides as a schedule does, from the same times: a missed one counts once, if it was due within a day. */
export function decideRoutine(routine: Routine, run: RoutineRun | undefined, now: Date): RoutineDecision {
  const dueAt = dueRun(parseCron(routine.cron), run === undefined ? undefined : [run.handledAt], now);
  if (dueAt === undefined) return { kind: 'none' };
  return { kind: run?.making === undefined ? 'run' : 'skip', dueAt };
}

/** Starts a briefing: the one due at `dueAt`, or without it one the user asked for with Run now. */
export function startBriefing(
  routine: Routine,
  run: RoutineRun | undefined,
  dueAt: IsoTimestamp | undefined,
  ctx: EventContext,
): RoutineChange & { readonly start: BriefingStart } {
  if (run?.making !== undefined) throw new DomainError(`${routine.name}'s previous briefing is still being made`);
  const due = dueAt === undefined ? {} : { dueAt };
  const briefingId = ctx.nextId();
  const { title, instructions } = routine;
  const start = { briefingId, title, instructions, startedAt: ctx.at, ...due };
  const actor = dueAt === undefined ? USER : SERVER;
  return {
    start,
    run: { routine: routine.name, handledAt: dueAt ?? ctx.at, making: start },
    events: [
      { id: ctx.nextId(), type: 'routine.started', at: ctx.at, routine: routine.name, actor, briefingId, ...due },
    ],
  };
}

/** Records that a time came while the previous briefing was still being made. */
export function skipBriefing(run: RoutineRun, dueAt: IsoTimestamp, ctx: EventContext): RoutineChange {
  const { routine } = run;
  return {
    run: { ...run, handledAt: dueAt },
    events: [{ id: ctx.nextId(), type: 'routine.skipped', at: ctx.at, routine, actor: SERVER, dueAt }],
  };
}

/** Records the made briefing, and that the routine is no longer making one. */
export function briefingMade(run: RoutineRun, briefing: Briefing, ctx: EventContext): RoutineChange {
  const { routine, handledAt } = run;
  return {
    run: { routine, handledAt },
    briefings: [briefing],
    events: [{ id: ctx.nextId(), type: 'briefing.made', at: ctx.at, routine, actor: SERVER, briefing }],
  };
}

/** Records a trial briefing, made from a draft: the event alone, as no routine has it. */
export function trialMade(briefing: Briefing, ctx: EventContext): RoutineChange {
  const { routine } = briefing;
  return { events: [{ id: ctx.nextId(), type: 'routine.trial_made', at: ctx.at, routine, actor: SERVER, briefing }] };
}

/**
 * Records that the user saved the routine's file; `was` is the cron time it had, if there was a file. A new cron time
 * counts from now, also for a routine that never ran: a time it would have had earlier today is not one it missed.
 */
export function routineSaved(
  { routine, was, created }: { readonly routine: Routine; readonly was: string | undefined; readonly created: boolean },
  run: RoutineRun | undefined,
  ctx: EventContext,
): RoutineChange {
  const base = { id: ctx.nextId(), type: 'routine.saved', at: ctx.at, routine: routine.name, actor: USER } as const;
  return {
    ...(was === routine.cron ? {} : { run: { ...run, routine: routine.name, handledAt: ctx.at } }),
    events: [{ ...base, ...routineSettings(routine), created }],
  };
}

/** Records that the user deleted the routine's file. */
export function routineDeleted(routine: string, ctx: EventContext): RoutineChange {
  return { events: [{ id: ctx.nextId(), type: 'routine.deleted', at: ctx.at, routine, actor: USER }] };
}

/** Marks the briefings Read, those that are Unread. */
export function readBriefings(briefings: readonly Briefing[], ctx: EventContext): RoutineChange {
  const unread = briefings.filter((b) => b.readAt === undefined);
  return {
    briefings: unread.map((b) => ({ ...b, readAt: ctx.at })),
    events: unread.map(({ id, routine }) => ({
      id: ctx.nextId(),
      type: 'briefing.read',
      at: ctx.at,
      routine,
      actor: USER,
      briefingId: id,
    })),
  };
}

/** When the calendar month of `now` began, in the server's time zone. */
export function monthStart(now: IsoTimestamp): IsoTimestamp {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth()).toISOString();
}

/** What the made briefings cost in all, Failed ones included; one that was cut off never told its cost. */
export function briefingSpendUsd(made: readonly BriefingMade[]): number {
  return made.reduce((sum, { briefing }) => sum + (briefing.costUsd ?? 0), 0);
}
