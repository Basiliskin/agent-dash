import type { SessionLineSummary } from '@agent-board/events';
import type { TaskOutcome } from './card.js';

/** How a session process ended: its exit code, and whether the runner stopped it at the task's time limit. */
export interface SessionExit {
  readonly code: number | null;
  readonly timedOut?: { readonly elapsedMs: number; readonly limitMs: number };
}

/**
 * How a task ended, from the session's exit, its final `result` entry if there was one,
 * and the turn limit it ran with.
 */
export function taskOutcome(
  exit: SessionExit,
  lastResult: SessionLineSummary | undefined,
  maxTurns: number,
): TaskOutcome {
  if (exit.timedOut) return { kind: 'failed', reason: { kind: 'time_limit', ...exit.timedOut } };
  if (lastResult?.hitTurnLimit === true) {
    return { kind: 'failed', reason: { kind: 'turn_limit', turns: lastResult.turns ?? maxTurns, limit: maxTurns } };
  }
  const { code } = exit;
  if (!lastResult) return failure(`Session exited with code ${String(code)} before reporting a result`, code);
  if (lastResult.isError === true || code !== 0) {
    return failure(lastResult.text || `Session exited with code ${String(code)}`, code);
  }
  return { kind: 'succeeded', resultText: lastResult.text };
}

function failure(message: string, exitCode: number | null): TaskOutcome {
  return {
    kind: 'failed',
    reason: { kind: 'session_error', message, ...(exitCode === null ? {} : { exitCode }) },
  };
}
