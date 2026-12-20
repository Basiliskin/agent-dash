import { describe, expect, it } from 'vitest';
import { openDatabase } from './database.js';
import { SqliteSessionLog } from './sqlite-session-log.js';

const AT = '2026-11-13T10:00:00.000Z';

describe(SqliteSessionLog.name, () => {
  it('stores each raw line and returns its entries as views numbered by line', () => {
    const log = new SqliteSessionLog(openDatabase(':memory:'));
    const views = log.append({
      cardId: 'c1',
      taskId: 't1',
      at: AT,
      raw: '{"type":"assistant"}',
      summaries: [
        { kind: 'assistant_text', text: 'hi' },
        { kind: 'tool_call', text: 'Bash ls', toolName: 'Bash' },
      ],
    });
    expect(views).toEqual([
      { kind: 'assistant_text', text: 'hi', id: '1.0', taskId: 't1', at: AT },
      { kind: 'tool_call', text: 'Bash ls', toolName: 'Bash', id: '1.1', taskId: 't1', at: AT },
    ]);
  });

  it('lists a card’s entries in the order the lines arrived, and only that card’s', () => {
    const log = new SqliteSessionLog(openDatabase(':memory:'));
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'a', summaries: [{ kind: 'unparsed', text: 'a' }] });
    log.append({ cardId: 'c2', taskId: 't2', at: AT, raw: 'b', summaries: [{ kind: 'unparsed', text: 'b' }] });
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'c', summaries: [{ kind: 'unparsed', text: 'c' }] });
    expect(log.listForCard('c1').map((v) => [v.id, v.text])).toEqual([
      ['1.0', 'a'],
      ['3.0', 'c'],
    ]);
  });

  it('finds the task’s latest result entry', () => {
    const log = new SqliteSessionLog(openDatabase(':memory:'));
    expect(log.lastResult('t1')).toBeUndefined();
    const result = (text: string) => ({ kind: 'result', text, isError: false }) as const;
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'r1', summaries: [result('first')] });
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'x', summaries: [{ kind: 'other', text: 'x' }] });
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'r2', summaries: [result('second')] });
    log.append({ cardId: 'c1', taskId: 't2', at: AT, raw: 'r3', summaries: [result('other task')] });
    expect(log.lastResult('t1')).toEqual(result('second'));
  });

  it('lists a card’s result entries, with their task', () => {
    const log = new SqliteSessionLog(openDatabase(':memory:'));
    const call = (text: string) => ({ kind: 'tool_call', text, toolName: 'Bash' }) as const;
    const result = { kind: 'result', text: 'ok', costUsd: 0.5 } as const;
    log.append({
      cardId: 'c1',
      taskId: 't1',
      at: AT,
      raw: 'a',
      summaries: [call('ls'), { kind: 'assistant_text', text: 'x' }],
    });
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'b', summaries: [call('first'), call('npm test')] });
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'c', summaries: [result] });
    log.append({ cardId: 'c2', taskId: 't2', at: AT, raw: 'd', summaries: [result, call('other')] });
    expect(log.resultsForCard('c1')).toMatchObject([{ ...result, taskId: 't1', at: AT }]);
  });

  it('finds the plan usage most recently reported by any session', () => {
    const log = new SqliteSessionLog(openDatabase(':memory:'));
    expect(log.latestUsage()).toBeUndefined();
    const usage = (fiveHourUtilization: number, fiveHourResetsAt?: string) =>
      ({
        kind: 'rate_limit',
        text: 'usage',
        fiveHourUtilization,
        ...(fiveHourResetsAt ? { fiveHourResetsAt } : {}),
      }) as const;
    log.append({ cardId: 'c1', taskId: 't1', at: AT, raw: 'u1', summaries: [usage(0.4, AT)] });
    expect(log.latestUsage()).toEqual({ fiveHourUtilization: 0.4, fiveHourResetsAt: AT });
    log.append({ cardId: 'c2', taskId: 't2', at: AT, raw: 'u2', summaries: [usage(0.6)] });
    log.append({
      cardId: 'c2',
      taskId: 't2',
      at: AT,
      raw: 'x',
      summaries: [{ kind: 'rate_limit', text: 'Plan usage updated' }],
    });
    expect(log.latestUsage()).toEqual({ fiveHourUtilization: 0.6 });
    log.append({
      cardId: 'c2',
      taskId: 't2',
      at: AT,
      raw: 'u3',
      summaries: [{ ...usage(0.7), sevenDayUtilization: 0.44, sevenDayResetsAt: AT }],
    });
    expect(log.latestUsage()).toEqual({ fiveHourUtilization: 0.7, sevenDayUtilization: 0.44, sevenDayResetsAt: AT });
  });

  it('reads a stored line again for usage its summary was stored without, such as the weekly window', () => {
    const log = new SqliteSessionLog(openDatabase(':memory:'));
    const raw = JSON.stringify({
      type: 'rate_limit_event',
      rate_limit_info: {
        unifiedWindows: { five_hour: { utilization: 0.5 }, seven_day: { utilization: 0.44, resetsAt: 1794569400 } },
      },
    });
    log.append({
      cardId: 'c1',
      taskId: 't1',
      at: AT,
      raw,
      summaries: [{ kind: 'rate_limit', text: 'Plan usage: 50% of the five-hour window', fiveHourUtilization: 0.5 }],
    });
    expect(log.latestUsage()).toEqual({
      fiveHourUtilization: 0.5,
      sevenDayUtilization: 0.44,
      sevenDayResetsAt: '2026-11-13T11:30:00.000Z',
    });
  });
});
