import { describe, expect, it } from 'vitest';
import type { SessionLineView, TraceEntryView } from '@agent-board/events';
import { sessionAt, sessionLabel, taskSessions } from './task-sessions';

function entry(at: string, type: string, sessionId?: string, taskId = 't1'): TraceEntryView {
  return { at, type, text: type, taskId, ...(sessionId === undefined ? {} : { sessionId }) };
}

function line(at: string, extra: Partial<SessionLineView> = {}, taskId = 't1'): SessionLineView {
  return { id: at, taskId, at, kind: 'assistant_text', text: at, ...extra };
}

const TRACE = [
  entry('01', 'task.started', 's1'),
  entry('03', 'card.rejected'),
  entry('03', 'task.reopened', 's1'),
  entry('05', 'task.reopened', 's2'),
  entry('06', 'task.held', 's2'),
  entry('07', 'task.started', 'other', 't2'),
];

const LINES = [
  line('00'),
  line('02', { kind: 'result', turns: 40, costUsd: 4.5 }),
  line('04', { kind: 'result', turns: 6, costUsd: 6.75 }),
  line('08', { kind: 'result', turns: 5, costUsd: 0.8 }),
  line('08.5', { kind: 'result' }),
  line('09', {}, 't2'),
];

describe('taskSessions', () => {
  it('splits the task’s lines at each new session, with what each session’s runs cost', () => {
    const sessions = taskSessions(
      TRACE,
      LINES.filter((l) => l.taskId === 't1'),
      't1',
    );
    expect(sessions.map((s) => [s.sessionId, s.number, s.fromSendBack, s.sendBacks, s.turns, s.costUsd])).toEqual([
      ['s1', 1, false, 1, 46, 11.25],
      ['s2', 2, true, 0, 5, 0.8],
    ]);
    expect(sessions[0]?.lines.map((l) => l.at)).toEqual(['00', '02', '04']);
    expect(sessions[1]?.lines.map((l) => l.at)).toEqual(['08', '08.5']);
  });

  it('shows every line as one session until the trace has loaded, or when it could not be read', () => {
    const sessions = taskSessions([], [line('01'), line('02', { kind: 'result', turns: 3, costUsd: 0.5 })], 't1');
    expect(sessions.map((s) => [s.number, s.fromSendBack, s.sendBacks, s.turns, s.costUsd])).toEqual([
      [1, false, 0, 3, 0.5],
    ]);
    expect(sessions[0]?.lines.map((l) => l.at)).toEqual(['01', '02']);
  });

  it('has no sessions for a task that never started', () => {
    expect(taskSessions(TRACE, [], 't3')).toEqual([]);
  });
});

describe('sessionLabel', () => {
  it('names the session, how it started, its send-backs, turns and cost', () => {
    const [first, second] = taskSessions(TRACE, LINES, 't1');
    expect(first && sessionLabel(first)).toBe('Session 1 · sent back 1× · 46 turns · $11.25');
    expect(second && sessionLabel(second)).toBe('Session 2 · fresh send-back · 5 turns · $0.80');
    const empty = taskSessions([entry('01', 'task.started', 's1')], [], 't1')[0];
    expect(empty && sessionLabel(empty)).toBe('Session 1');
  });
});

describe('sessionAt', () => {
  const session = (sessionId: string, at: string) => ({
    sessionId,
    at,
    number: 1,
    fromSendBack: false,
    sendBacks: 0,
    lines: [],
    turns: 0,
    costUsd: 0,
  });

  it('finds the session a run happened in, or the first when the run began before any', () => {
    const sessions = [session('s1', '02'), session('s2', '20')];
    expect(sessionAt(sessions, '10')?.sessionId).toBe('s1');
    expect(sessionAt(sessions, '20')?.sessionId).toBe('s2');
    expect(sessionAt(sessions, '01')?.sessionId).toBe('s1');
    expect(sessionAt([], '01')).toBeUndefined();
  });
});
