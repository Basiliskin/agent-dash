import type { SessionLineSummary } from '@agent-board/events';
import type { TaskOutcome } from './card.js';

/** How a task ended, from the session's exit code and its final `result` entry, if there was one. */
export function taskOutcome(exitCode: number | null, lastResult: SessionLineSummary | undefined): TaskOutcome {
  if (!lastResult) {
    return failure(`Session exited with code ${String(exitCode)} before reporting a result`, exitCode);
  }
  if (lastResult.isError === true || exitCode !== 0) {
    return failure(lastResult.text || `Session exited with code ${String(exitCode)}`, exitCode);
  }
  return { kind: 'succeeded', resultText: lastResult.text };
}

function failure(message: string, exitCode: number | null): TaskOutcome {
  return {
    kind: 'failed',
    reason: { kind: 'session_error', message, ...(exitCode === null ? {} : { exitCode }) },
  };
}
