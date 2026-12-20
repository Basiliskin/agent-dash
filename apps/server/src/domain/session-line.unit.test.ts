import { describe, expect, it } from 'vitest';
import { summarizeSessionLine } from './session-line.js';

const line = (value: unknown): string => JSON.stringify(value);

describe('summarizeSessionLine', () => {
  it('marks a line that is not JSON as unparsed, clipped to 500 characters', () => {
    const [entry] = summarizeSessionLine('x'.repeat(600));
    expect(entry?.kind).toBe('unparsed');
    expect(entry?.text).toHaveLength(501);
  });

  it('marks JSON that is not an object as unparsed', () => {
    expect(summarizeSessionLine('[1,2]')).toEqual([{ kind: 'unparsed', text: '[1,2]' }]);
  });

  it('reads the session start with its model', () => {
    expect(summarizeSessionLine(line({ type: 'system', subtype: 'init', model: 'claude-opus-5-5' }))).toEqual([
      { kind: 'init', text: 'Session started with claude-opus-5-5' },
    ]);
    expect(summarizeSessionLine(line({ type: 'system', subtype: 'init' }))[0]?.text).toBe(
      'Session started with unknown model',
    );
  });

  it('reads a denied tool call as an error', () => {
    const raw = line({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash', message: 'denied' });
    expect(summarizeSessionLine(raw)).toEqual([
      { kind: 'permission_denied', text: 'denied', toolName: 'Bash', isError: true },
    ]);
  });

  it('keeps other system lines as their subtype', () => {
    expect(summarizeSessionLine(line({ type: 'system', subtype: 'thinking_tokens' }))).toEqual([
      { kind: 'other', text: 'system/thinking_tokens' },
    ]);
  });

  it('splits an assistant message into its text and tool calls', () => {
    const raw = line({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: 'Installing.' },
          { type: 'tool_use', name: 'Bash', input: { command: 'npm install' } },
          { type: 'tool_use', name: 'Read', input: { file_path: '/a.ts' } },
          { type: 'tool_use', name: 'Todo', input: { items: [1] } },
          { type: 'tool_use', name: 'Odd', input: 'not an object' },
          { type: 'thinking', thinking: 'hidden' },
          'not a block',
        ],
      },
    });
    expect(summarizeSessionLine(raw)).toEqual([
      { kind: 'assistant_text', text: 'Installing.' },
      { kind: 'tool_call', toolName: 'Bash', text: 'Bash npm install' },
      { kind: 'tool_call', toolName: 'Read', text: 'Read /a.ts' },
      { kind: 'tool_call', toolName: 'Todo', text: 'Todo {"items":[1]}' },
      { kind: 'tool_call', toolName: 'Odd', text: 'Odd ' },
    ]);
  });

  it('reads tool results from string or text-part content and marks errors', () => {
    const raw = line({
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', content: 'ok', is_error: false },
          {
            type: 'tool_result',
            content: [
              { type: 'text', text: 'a' },
              { type: 'text', text: 'b' },
            ],
            is_error: true,
          },
          { type: 'tool_result', content: 42 },
          { type: 'text', text: 'not a result' },
        ],
      },
    });
    expect(summarizeSessionLine(raw)).toEqual([
      { kind: 'tool_result', text: 'ok', isError: false },
      { kind: 'tool_result', text: 'a\nb', isError: true },
      { kind: 'tool_result', text: '', isError: false },
    ]);
  });

  it('returns nothing for a message without content', () => {
    expect(summarizeSessionLine(line({ type: 'assistant', message: {} }))).toEqual([]);
    expect(summarizeSessionLine(line({ type: 'user' }))).toEqual([]);
  });

  it('reads the five-hour plan usage', () => {
    const raw = line({
      type: 'rate_limit_event',
      rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.274 } } },
    });
    expect(summarizeSessionLine(raw)).toEqual([
      { kind: 'rate_limit', text: 'Plan usage: 27% of the five-hour window', fiveHourUtilization: 0.274 },
    ]);
    expect(summarizeSessionLine(line({ type: 'rate_limit_event' }))).toEqual([
      { kind: 'rate_limit', text: 'Plan usage updated' },
    ]);
  });

  it('reads when the five-hour window resets', () => {
    const raw = line({
      type: 'rate_limit_event',
      rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.5, resetsAt: 1794569400 } } },
    });
    expect(summarizeSessionLine(raw)[0]?.fiveHourResetsAt).toBe('2026-11-13T11:30:00.000Z');
  });

  it('reads the weekly plan usage beside the five-hour one, or alone', () => {
    const both = line({
      type: 'rate_limit_event',
      rate_limit_info: {
        unifiedWindows: {
          five_hour: { utilization: 0.1 },
          seven_day: { utilization: 0.44, resetsAt: 1794569400 },
        },
      },
    });
    expect(summarizeSessionLine(both)).toEqual([
      {
        kind: 'rate_limit',
        text: 'Plan usage: 10% of the five-hour window, 44% of the week',
        fiveHourUtilization: 0.1,
        sevenDayUtilization: 0.44,
        sevenDayResetsAt: '2026-11-13T11:30:00.000Z',
      },
    ]);
    const weekOnly = line({
      type: 'rate_limit_event',
      rate_limit_info: { unifiedWindows: { seven_day: { utilization: 0.5 } } },
    });
    expect(summarizeSessionLine(weekOnly)).toEqual([
      { kind: 'rate_limit', text: 'Plan usage: 50% of the week', sevenDayUtilization: 0.5 },
    ]);
  });

  it('reads the final result with cost and turns when present', () => {
    const full = line({
      type: 'result',
      result: 'done',
      is_error: false,
      total_cost_usd: 0.25,
      num_turns: 7,
      duration_ms: 9000,
    });
    expect(summarizeSessionLine(full)).toEqual([
      { kind: 'result', text: 'done', isError: false, costUsd: 0.25, turns: 7, durationMs: 9000 },
    ]);
    expect(summarizeSessionLine(line({ type: 'result', is_error: true }))).toEqual([
      { kind: 'result', text: '', isError: true },
    ]);
  });

  it('marks a result that stopped at the turn limit', () => {
    const raw = line({ type: 'result', subtype: 'error_max_turns', is_error: true, num_turns: 41 });
    expect(summarizeSessionLine(raw)).toEqual([
      { kind: 'result', text: '', isError: true, turns: 41, hitTurnLimit: true },
    ]);
  });

  it('keeps unknown event types as other', () => {
    expect(summarizeSessionLine(line({ type: 'stream_event' }))).toEqual([{ kind: 'other', text: 'stream_event' }]);
    expect(summarizeSessionLine(line({ no: 'type' }))).toEqual([{ kind: 'other', text: 'unknown event' }]);
  });
});
