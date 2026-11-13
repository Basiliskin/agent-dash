import type { CardFlag, FleetTaskView, StuckReason } from '@agent-board/events';

/** A length of time in a few characters: "45s", "4m 05s", "1h 02m". */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  if (seconds < 60) return `${String(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)}m ${pad(seconds % 60)}s`;
  return `${String(Math.floor(minutes / 60))}h ${pad(minutes % 60)}m`;
}

const STUCK: Record<StuckReason, string> = {
  quiet: 'Looks stuck: no events for a while',
  looping: 'Looks stuck: the same tool call again and again',
};

/** One row of the Fleet page, as text. */
export interface FleetRow {
  status: string;
  runTime: string;
  turns: string;
  cost: string;
  lastEvent: string;
  stuck?: string;
}

export function fleetRow(task: FleetTaskView): FleetRow {
  const status =
    task.status === 'running' ? 'Running' : task.resumeRequested ? 'Paused, resumes when a slot is free' : 'Paused';
  return {
    status,
    runTime: duration(task.runMs),
    turns: String(task.turns),
    cost: `$${task.cardCostUsd.toFixed(2)}`,
    lastEvent: task.status === 'running' ? `${duration(task.quietMs)} ago` : '–',
    ...(task.stuck === undefined ? {} : { stuck: STUCK[task.stuck] }),
  };
}

/** What the user can do to a task on the Fleet page. */
export function fleetActions(task: FleetTaskView): { canPause: boolean; canResume: boolean } {
  return { canPause: task.status === 'running', canResume: task.status === 'paused' && task.resumeRequested !== true };
}

const FLAGS: Record<CardFlag, string> = { paused: 'Paused', looks_stuck: 'Looks stuck' };

/** The badge on a board tile, if the card has one. */
export function flagLabel(flag: CardFlag | undefined): string | undefined {
  return flag === undefined ? undefined : FLAGS[flag];
}
