import type { FreshSessionReason, TaskEvent } from '@agent-board/events';
import { usd } from '../domain/cost.js';
import { COSTLY_RUN_USD, SEND_BACKS_BEFORE_FRESH } from '../domain/send-back-session.js';

// How the card's trace words a task going on in a session: resumed, sent back into its own, or into a fresh one.

const RESUMED = {
  paused: 'Resumed after the pause',
  interrupted: 'Resumed after the restart',
  asking: 'Went on with your answers',
  launch: 'Started once a slot was free',
  resume: 'Went on once a slot was free',
  fresh: 'Started its fresh session once a slot was free',
} as const;

/** Why a send-back started a fresh session, after "Sent back into a fresh session: ". */
const FRESH_BECAUSE: Record<FreshSessionReason, string> = {
  later_work: 'other tasks ran after it',
  sent_back_often: `its session was sent back ${String(SEND_BACKS_BEFORE_FRESH)} times already`,
  costly_run: `its last run cost ${usd(COSTLY_RUN_USD)} or more`,
};

type GoingOn = Extract<TaskEvent, { type: 'task.resumed' | 'task.reopened' }>;

/** Whether the event has the task go on in a session it already had or a fresh one a send-back started. */
export function goesOn(event: TaskEvent): event is GoingOn {
  return event.type === 'task.resumed' || event.type === 'task.reopened';
}

export function describeSessionGoingOn(event: GoingOn): string {
  if (event.type === 'task.resumed') return RESUMED[event.held ?? event.from];
  return event.fresh === undefined
    ? 'Sent back into its own session'
    : `Sent back into a fresh session: ${FRESH_BECAUSE[event.fresh]}`;
}
