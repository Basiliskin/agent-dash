import { describe, expect, it } from 'vitest';
import type { TraceEntryView } from '@agent-board/events';
import { sessionStats, totalCost, traceTime } from './trace';

const entry = (extra: Partial<TraceEntryView> = {}): TraceEntryView => ({
  at: '2026-11-13T10:04:05.000Z',
  type: 'session.result',
  text: 'Session ended',
  ...extra,
});

describe('sessionStats', () => {
  it('lists turns, time and cost that the session reported', () => {
    expect(sessionStats(entry({ turns: 4, durationMs: 65_400, costUsd: 0.123 }))).toBe('4 turns · 1m 5s · $0.12');
    expect(sessionStats(entry({ durationMs: 9_600 }))).toBe('10s');
    expect(sessionStats(entry())).toBe('');
  });
});

describe('traceTime', () => {
  it('shows the time of day of the entry', () => {
    expect(traceTime(entry(), 'en-GB')).toMatch(/^\d\d:\d\d:05$/);
  });
});

describe('totalCost', () => {
  it('adds up the sessions’ costs, and has none when no session reported one', () => {
    expect(totalCost([entry({ costUsd: 0.25 }), entry(), entry({ costUsd: 0.5 })])).toBe(0.75);
    expect(totalCost([entry()])).toBeUndefined();
  });
});
