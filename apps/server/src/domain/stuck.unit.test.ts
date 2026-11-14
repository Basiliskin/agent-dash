import { describe, expect, it } from 'vitest';
import type { SessionLineView } from '@agent-board/events';
import { latestActivity, quietMs, stuckReason, turnCount } from './stuck.js';

const NOW = '2026-11-13T10:10:00.000Z';
const limits = { quietMs: 300_000, repeats: 3 };
const line = (id: string, extra: Partial<SessionLineView> = {}): SessionLineView => ({
  id,
  taskId: 't',
  at: '2026-11-13T10:08:00.000Z',
  kind: 'assistant_text',
  text: 'hi',
  ...extra,
});
const call = (id: string, text = 'ls', toolName = 'Bash') => line(id, { kind: 'tool_call', text, toolName });

describe('quietMs', () => {
  it('counts from the last line, or from the start of the current run when that is later', () => {
    expect(quietMs([line('1.0')], 600_000, NOW)).toBe(120_000);
    expect(quietMs([line('1.0')], 30_000, NOW)).toBe(30_000);
    expect(quietMs([], 45_000, NOW)).toBe(45_000);
  });
});

describe('turnCount', () => {
  it('counts each output line with the agent’s words or tool calls once', () => {
    const lines = [
      line('1.0'),
      call('1.1'),
      line('2.0', { kind: 'tool_result' }),
      call('3.0'),
      line('4.0', { kind: 'init' }),
    ];
    expect(turnCount(lines)).toBe(2);
  });
});

describe('stuckReason', () => {
  it('flags a task quiet for the limit', () => {
    expect(stuckReason([], 300_000, limits)).toBe('quiet');
    expect(stuckReason([], 299_999, limits)).toBeUndefined();
  });

  it('flags the same tool call repeated the limit times in a row, other lines in between', () => {
    const looping = [call('1.0', 'cat a'), call('2.0'), line('2.1', { kind: 'tool_result' }), call('3.0'), call('4.0')];
    expect(stuckReason(looping, 0, limits)).toBe('looping');
  });

  it('leaves alone fewer repeats, different inputs, or different tools', () => {
    expect(stuckReason([call('1.0'), call('2.0')], 0, limits)).toBeUndefined();
    expect(stuckReason([call('1.0'), call('2.0', 'pwd'), call('3.0')], 0, limits)).toBeUndefined();
    expect(stuckReason([call('1.0'), call('2.0', 'ls', 'Read'), call('3.0')], 0, limits)).toBeUndefined();
  });
});

describe('latestActivity', () => {
  it('gives the latest tool call and the latest message', () => {
    expect(
      latestActivity([
        line('1', { text: 'first' }),
        call('2', 'ls'),
        line('3', { text: 'last' }),
        call('4', 'npm test'),
      ]),
    ).toEqual({
      now: 'npm test',
      said: 'last',
    });
    expect(latestActivity([])).toEqual({});
  });
});
