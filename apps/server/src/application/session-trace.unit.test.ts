import { describe, expect, it } from 'vitest';
import type { TaskEvent } from '@agent-board/events';
import { describeSessionGoingOn, goesOn } from './session-trace.js';

const base = { id: 'e', at: '01', cardId: 'c', taskId: 't', agent: 'builder' } as const;

const reopened: TaskEvent = {
  ...base,
  type: 'task.reopened',
  actor: { kind: 'user' },
  from: 'done',
  to: 'running',
  sessionId: 's2',
  comment: 'Fix it',
};

describe('describeSessionGoingOn', () => {
  it('says whether a send-back went into the task’s own session or a fresh one, and why', () => {
    expect(goesOn(reopened) && describeSessionGoingOn(reopened)).toBe('Sent back into its own session');
    const fresh = { ...reopened, fresh: 'costly_run', previousSessionId: 's1' } as const;
    expect(describeSessionGoingOn(fresh)).toBe('Sent back into a fresh session: its last run cost $3.00 or more');
  });

  it('says how a held fresh send-back started', () => {
    const resumed: TaskEvent = {
      ...base,
      type: 'task.resumed',
      actor: { kind: 'server' },
      from: 'paused',
      to: 'running',
      sessionId: 's2',
      held: 'fresh',
    };
    expect(describeSessionGoingOn(resumed)).toBe('Started its fresh session once a slot was free');
  });

  it('leaves other task events alone', () => {
    expect(
      goesOn({
        ...base,
        type: 'task.paused',
        actor: { kind: 'user' },
        from: 'running',
        to: 'paused',
        sessionId: 's',
        ranMs: 1,
      }),
    ).toBe(false);
  });
});
