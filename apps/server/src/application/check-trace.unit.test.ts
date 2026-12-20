import { describe, expect, it } from 'vitest';
import type { TaskEvent } from '@agent-board/events';
import { checkLine, isCheckEvent, type CheckEvent } from './check-trace.js';

const BASE = { id: 'e', at: '2026-12-20T10:00:00.000Z', cardId: 'c', actor: { kind: 'server' } } as const;
const TASK = { ...BASE, taskId: 't', agent: 'builder', from: 'running', to: 'running' } as const;
const STARTED: CheckEvent = { ...TASK, type: 'task.check_started', command: 'npm run test:e2e' };
const RAN: CheckEvent = {
  ...TASK,
  type: 'task.check_ran',
  command: 'npm run test:e2e',
  passed: false,
  exitCode: 1,
  durationMs: 61_000,
  output: '1 failed',
};

describe('isCheckEvent', () => {
  it('picks out the project check’s events', () => {
    expect(isCheckEvent(STARTED)).toBe(true);
    expect(isCheckEvent(RAN)).toBe(true);
    const paused: TaskEvent = {
      ...TASK,
      type: 'task.paused',
      actor: { kind: 'user' },
      to: 'paused',
      sessionId: 's',
      ranMs: 1,
    };
    expect(isCheckEvent(paused)).toBe(false);
  });
});

describe('checkLine', () => {
  it('says the check started, and how it ended', () => {
    expect(checkLine(STARTED)).toBe("Running the project's check outside the sandbox: npm run test:e2e");
    expect(checkLine(RAN)).toBe("The project's check failed with exit code 1 after 1m 1s: npm run test:e2e");
  });
});
