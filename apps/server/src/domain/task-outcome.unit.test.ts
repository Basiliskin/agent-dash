import { describe, expect, it } from 'vitest';
import { taskOutcome } from './task-outcome.js';

describe('taskOutcome', () => {
  it('succeeds with the result text when the session exited cleanly with a successful result', () => {
    expect(taskOutcome({ code: 0 }, { kind: 'result', text: 'note', isError: false }, 40)).toEqual({
      kind: 'succeeded',
      resultText: 'note',
    });
  });

  it('fails when the session reported no result, keeping the exit code', () => {
    expect(taskOutcome({ code: 143 }, undefined, 40)).toEqual({
      kind: 'failed',
      reason: {
        kind: 'session_error',
        message: 'Session exited with code 143 before reporting a result',
        exitCode: 143,
      },
    });
  });

  it('fails without an exit code when the session was killed by a signal', () => {
    expect(taskOutcome({ code: null }, undefined, 40)).toEqual({
      kind: 'failed',
      reason: { kind: 'session_error', message: 'Session exited with code null before reporting a result' },
    });
  });

  it('fails with the result text when the result is an error', () => {
    expect(taskOutcome({ code: 0 }, { kind: 'result', text: 'broke', isError: true }, 40)).toMatchObject({
      kind: 'failed',
      reason: { message: 'broke', exitCode: 0 },
    });
  });

  it('fails when the exit code is not zero, even with a successful result', () => {
    expect(taskOutcome({ code: 1 }, { kind: 'result', text: '', isError: false }, 40)).toMatchObject({
      kind: 'failed',
      reason: { message: 'Session exited with code 1', exitCode: 1 },
    });
  });

  it('fails at the time limit when the runner stopped the session', () => {
    const timedOut = { elapsedMs: 60_100, limitMs: 60_000 };
    expect(taskOutcome({ code: null, timedOut }, undefined, 40)).toEqual({
      kind: 'failed',
      reason: { kind: 'time_limit', elapsedMs: 60_100, limitMs: 60_000 },
    });
  });

  it('fails at the turn limit when the session stopped there', () => {
    const result = { kind: 'result', text: '', isError: true, hitTurnLimit: true } as const;
    expect(taskOutcome({ code: 1 }, { ...result, turns: 41 }, 40)).toEqual({
      kind: 'failed',
      reason: { kind: 'turn_limit', turns: 41, limit: 40 },
    });
    expect(taskOutcome({ code: 1 }, result, 40)).toMatchObject({ reason: { turns: 40 } });
  });
});
