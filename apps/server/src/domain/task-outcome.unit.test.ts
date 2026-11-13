import { describe, expect, it } from 'vitest';
import { taskOutcome } from './task-outcome.js';

describe('taskOutcome', () => {
  it('succeeds with the result text when the session exited cleanly with a successful result', () => {
    expect(taskOutcome(0, { kind: 'result', text: 'note', isError: false })).toEqual({
      kind: 'succeeded',
      resultText: 'note',
    });
  });

  it('fails when the session reported no result, keeping the exit code', () => {
    expect(taskOutcome(143, undefined)).toEqual({
      kind: 'failed',
      reason: {
        kind: 'session_error',
        message: 'Session exited with code 143 before reporting a result',
        exitCode: 143,
      },
    });
  });

  it('fails without an exit code when the session was killed by a signal', () => {
    expect(taskOutcome(null, undefined)).toEqual({
      kind: 'failed',
      reason: { kind: 'session_error', message: 'Session exited with code null before reporting a result' },
    });
  });

  it('fails with the result text when the result is an error', () => {
    expect(taskOutcome(0, { kind: 'result', text: 'max turns reached', isError: true })).toMatchObject({
      kind: 'failed',
      reason: { message: 'max turns reached', exitCode: 0 },
    });
  });

  it('fails when the exit code is not zero, even with a successful result', () => {
    expect(taskOutcome(1, { kind: 'result', text: '', isError: false })).toMatchObject({
      kind: 'failed',
      reason: { message: 'Session exited with code 1', exitCode: 1 },
    });
  });
});
