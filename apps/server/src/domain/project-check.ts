import type { BoardEvent, CardId, HandoffNote, ProjectCheck } from '@agent-board/events';
import { DomainError, SERVER, type EventContext, type Task } from './card.js';

/** How long a check may run when the user sets none, in minutes. */
export const DEFAULT_CHECK_MINUTES = 15;
/** The longest time limit a check may have, in minutes. */
export const MAX_CHECK_MINUTES = 120;
/** How many of its last output lines a check's event keeps. */
export const CHECK_OUTPUT_LINES = 200;
/** How many of them the blocking finding quotes for the agent. */
const FINDING_OUTPUT_LINES = 60;

/** What one run of a project's check did. */
export interface CheckRun {
  readonly command: string;
  readonly passed: boolean;
  /** Null when the command was stopped, as when it ran out of time. */
  readonly exitCode: number | null;
  readonly timedOut?: true;
  readonly durationMs: number;
  /** The last lines it printed, standard output and error together. */
  readonly output: string;
}

/** The check as the user typed it: a command, trimmed, and a time limit in whole minutes, 15 unless given. */
export function projectCheck(input: { command: string; timeoutMinutes?: number }): ProjectCheck {
  const command = input.command.trim();
  if (command === '') throw new DomainError('A check needs a command');
  if (command.includes('\n')) throw new DomainError('A check is one line: join several commands with &&');
  const timeoutMinutes = input.timeoutMinutes ?? DEFAULT_CHECK_MINUTES;
  if (!Number.isInteger(timeoutMinutes) || timeoutMinutes < 1 || timeoutMinutes > MAX_CHECK_MINUTES) {
    throw new DomainError(`A check’s time limit is a whole number of minutes, 1 to ${String(MAX_CHECK_MINUTES)}`);
  }
  return { command, timeoutMinutes };
}

/** The last `count` lines of `text`, without trailing blank lines. */
export function lastLines(text: string, count: number): string {
  return text.trimEnd().split('\n').slice(-count).join('\n');
}

/** How the check ended, in words: "passed in 2m 5s", "failed with exit code 1 after 40s", "ran out of its time". */
export function checkOutcome(run: CheckRun): string {
  const took = duration(run.durationMs);
  if (run.passed) return `passed in ${took}`;
  if (run.timedOut === true) return `was stopped after ${took}, its time limit`;
  return run.exitCode === null
    ? `was stopped after ${took}`
    : `failed with exit code ${String(run.exitCode)} after ${took}`;
}

/** The blocking finding a failed check puts in the task's note: what ran, how it ended, and its output's end. */
export function checkFinding(run: CheckRun): string {
  const output = lastLines(run.output, FINDING_OUTPUT_LINES);
  const shown = output === '' ? 'It printed nothing.' : `Its output ends:\n\n\`\`\`\n${output}\n\`\`\``;
  return [
    `The project's check \`${run.command}\` ${checkOutcome(run)}. The board runs it outside the sandbox, in this task's worktree, after each task that commits.`,
    shown,
  ].join('\n\n');
}

/** The note with a failed check's finding first among its blocking findings. A passed check leaves it as it is. */
export function withCheckFinding(note: HandoffNote, run: CheckRun): HandoffNote {
  if (run.passed) return note;
  return { ...note, blocking: [checkFinding(run), ...(note.blocking ?? [])] };
}

/** The server starts the project's check for the card's running task. */
export function checkStarted(cardId: CardId, task: Task, command: string, ctx: EventContext): BoardEvent {
  return {
    id: ctx.nextId(),
    type: 'task.check_started',
    at: ctx.at,
    cardId,
    actor: SERVER,
    taskId: task.id,
    agent: task.agent,
    from: 'running',
    to: 'running',
    command,
  };
}

/** What the project's check did for the card's running task. */
export function checkRan(cardId: CardId, task: Task, run: CheckRun, ctx: EventContext): BoardEvent {
  return {
    id: ctx.nextId(),
    type: 'task.check_ran',
    at: ctx.at,
    cardId,
    actor: SERVER,
    taskId: task.id,
    agent: task.agent,
    from: 'running',
    to: 'running',
    command: run.command,
    passed: run.passed,
    exitCode: run.exitCode,
    ...(run.timedOut === true ? { timedOut: true as const } : {}),
    durationMs: run.durationMs,
    output: lastLines(run.output, CHECK_OUTPUT_LINES),
  };
}

/** What a task's prompt says of the project's check, so the agent leaves to the board what only runs outside it. */
export function checkPrompt(check: ProjectCheck): string {
  return [
    `**Project check:** after your task ends, if your branch has commits, the board runs \`${check.command}\` in your`,
    'worktree, outside the sandbox. If it fails, its output comes back to you as a blocking finding. Do not run it',
    'yourself, nor the parts of it the sandbox stops (browser tests cannot start here); run the rest of the checks as usual.',
  ].join(' ');
}

/** How long a check ran: "40s", "2m 5s", or past an hour, as a check may run two, "1h 35m". */
function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  if (hours > 0) return `${String(hours)}h ${String(minutes)}m`;
  return minutes === 0 ? `${String(seconds)}s` : `${String(minutes)}m ${String(seconds % 60)}s`;
}
