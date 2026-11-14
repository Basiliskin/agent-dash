import type { CapacityView, CardFlag, FleetTaskView, QueuedCardView, StuckReason } from '@agent-board/events';

/** A length of time in a few characters: "45s", "4m 05s", "1h 02m". */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  if (seconds < 60) return `${String(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)}m ${pad(seconds % 60)}s`;
  return `${String(Math.floor(minutes / 60))}h ${pad(minutes % 60)}m`;
}

/** A share of a limit at which the Fleet page warns. */
const NEAR = 0.8;

/** Something wrong with a task, or about to be, in a few words; `bad` when it is stuck. */
export interface Trouble {
  kind: StuckReason | 'time' | 'turns' | 'cost';
  text: string;
  tone: 'bad' | 'warn';
}

/** Why a task needs a look: it looks stuck, or it is close to its time, turn or card cost limit. */
export function troubles(task: FleetTaskView, costLimitUsd: number): Trouble[] {
  const found: Trouble[] = [];
  if (task.stuck === 'looping') found.push({ kind: 'looping', text: 'Same tool call again and again', tone: 'bad' });
  if (task.stuck === 'quiet') found.push({ kind: 'quiet', text: `Quiet for ${duration(task.quietMs)}`, tone: 'bad' });
  const limitMs = (task.timeLimitMinutes ?? Infinity) * 60_000;
  if (task.runMs >= limitMs * NEAR) {
    found.push({ kind: 'time', text: `${duration(limitMs - task.runMs)} left of its time`, tone: 'warn' });
  }
  const maxTurns = task.maxTurns ?? Infinity;
  if (task.turns >= maxTurns * NEAR) {
    found.push({ kind: 'turns', text: `${String(maxTurns - task.turns)} turns left`, tone: 'warn' });
  }
  if (task.cardCostUsd >= costLimitUsd * NEAR) {
    found.push({ kind: 'cost', text: `Card at ${usd(task.cardCostUsd)} of ${usd(costLimitUsd)}`, tone: 'warn' });
  }
  return found;
}

function usd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/** Tasks that need a look first, then running ones, then paused ones; otherwise in the order given. */
export function byUrgency(tasks: readonly FleetTaskView[], costLimitUsd: number): FleetTaskView[] {
  const rank = (t: FleetTaskView) => {
    if (troubles(t, costLimitUsd).length > 0) return 0;
    return t.status === 'running' ? 1 : 2;
  };
  return [...tasks].sort((a, b) => rank(a) - rank(b));
}

/** A task's state in words. A paused task the user asked to resume waits for a free slot. */
export function statusText(task: Pick<FleetTaskView, 'status' | 'resumeRequested'>): string {
  if (task.status === 'running') return 'Running';
  return task.resumeRequested ? 'Paused · resumes when a slot frees' : 'Paused';
}

/** One limit as a meter: how much is used, shown amber from 80% and red at the limit. */
export interface Meter {
  label: string;
  /** How much of the limit is used, 0 to 100. */
  percent: number;
  text: string;
  tone: 'ok' | 'warn' | 'bad';
}

function meter(label: string, used: number, limit: number, text: string): Meter {
  const share = Math.min(1, used / limit);
  return { label, percent: share * 100, text, tone: share >= 1 ? 'bad' : share >= NEAR ? 'warn' : 'ok' };
}

/** The task's time, turns and card cost against their limits; time and turns only when the agent's limits are known. */
export function meters(task: FleetTaskView, costLimitUsd: number): Meter[] {
  const { timeLimitMinutes, maxTurns } = task;
  return [
    ...(timeLimitMinutes === undefined
      ? []
      : [
          meter(
            'Time',
            task.runMs,
            timeLimitMinutes * 60_000,
            `${duration(task.runMs)} / ${String(timeLimitMinutes)}m`,
          ),
        ]),
    ...(maxTurns === undefined
      ? []
      : [meter('Turns', task.turns, maxTurns, `${String(task.turns)} / ${String(maxTurns)}`)]),
    meter('Card cost', task.cardCostUsd, costLimitUsd, `${usd(task.cardCostUsd)} / ${usd(costLimitUsd)}`),
  ];
}

/** Plan usage in a line, with whether it holds new starts and when it resets. */
export function usageLine(capacity: CapacityView, now: Date): { text: string; held: boolean } {
  const { fiveHourUtilization: usage, fiveHourResetsAt: resetsAt, heldForUsage: held } = capacity;
  if (usage === undefined) return { text: 'Plan usage not reported yet', held };
  const parts = [`Plan usage ${String(Math.round(usage * 100))}%`];
  if (held) parts.push('new starts wait');
  if (resetsAt !== undefined) parts.push(`resets in ${duration(Date.parse(resetsAt) - now.getTime())}`);
  return { text: parts.join(' · '), held };
}

/** A queued card's agent, how long it has waited, and what for. */
export function queueNote(card: QueuedCardView, now: Date): string {
  const waited = duration(now.getTime() - Date.parse(card.readyAt));
  const why = card.waitsFor === 'usage' ? 'held for plan usage' : 'waits for a slot';
  return `${card.agent} · waiting ${waited} · ${why}`;
}

/** The task the page opens on: the one most in need of a look. */
export function initialTask(tasks: readonly FleetTaskView[], costLimitUsd: number): string | undefined {
  return byUrgency(tasks, costLimitUsd)[0]?.taskId;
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
