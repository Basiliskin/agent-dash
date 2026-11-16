import { describe, expect, it } from 'vitest';
import type { SessionLineView } from '@agent-board/events';
import { clockTime, plural, sessionTotals, sessionTurns, toolUseTime, turnMeta } from './session-turns';

let next = 0;
function line(
  kind: SessionLineView['kind'],
  text: string,
  second: number,
  extra: Partial<SessionLineView> = {},
): SessionLineView {
  next += 1;
  return {
    id: `l${String(next).padStart(3, '0')}`,
    taskId: 't',
    at: `2026-11-16T12:00:${String(second).padStart(2, '0')}.000Z`,
    kind,
    text,
    ...extra,
  };
}

const at = (second: number) => Date.parse(`2026-11-16T12:00:${String(second).padStart(2, '0')}.000Z`);
const all = { errorsOnly: false, search: '' };

const session: SessionLineView[] = [
  line('init', 'session started', 0),
  line('assistant_text', 'Reading the spec\nthen the code', 1),
  line('tool_call', 'Bash git log -3', 2, { toolName: 'Bash' }),
  line('tool_result', 'commit e8a1', 4),
  line('tool_call', 'Read apps/a.ts', 5),
  line('tool_call', 'Read apps/b.ts', 5),
  line('tool_result', 'a contents', 6),
  line('tool_result', 'no such file', 7, { isError: true }),
  line('assistant_text', 'Now the lint', 10),
  line('tool_call', 'Bash npx eslint .', 11, { toolName: 'Bash' }),
];

describe('sessionTurns', () => {
  const turns = sessionTurns(session, all);

  it('groups lines into turns, newest first, starting a turn each time the agent speaks', () => {
    expect(turns.map((t) => t.said?.firstLine)).toEqual(['Now the lint', 'Reading the spec', undefined]);
    expect(turns[1]?.said).toEqual({
      text: 'Reading the spec\nthen the code',
      firstLine: 'Reading the spec',
      isResult: false,
    });
  });

  it('keeps lines before the agent first spoke in a turn of their own', () => {
    expect(turns[2]?.toolUses.map((u) => u.label)).toEqual(['Start']);
    expect(turns[2]?.start).toBe(at(0));
  });

  it('pairs each output with the oldest waiting call, tool uses newest first', () => {
    const uses = turns[1]?.toolUses ?? [];
    expect(uses.map((u) => [u.label, u.summary, u.output, u.isError])).toEqual([
      ['Read', 'apps/b.ts', 'no such file', true],
      ['Read', 'apps/a.ts', 'a contents', false],
      ['Bash', 'git log -3', 'commit e8a1', false],
    ]);
    expect(turns[1]?.errors).toBe(1);
    expect(turns[1]?.spanMs).toBe(at(7) - at(1));
  });

  it('leaves a call without output waiting, and the turn spans to its start', () => {
    const [use] = turns[0]?.toolUses ?? [];
    expect(use).toMatchObject({ label: 'Bash', call: 'npx eslint .', waiting: true });
    expect(turns[0]?.spanMs).toBe(at(11) - at(10));
  });

  it('marks a result as the session result and a turn with no tool uses as zero long', () => {
    const [turn] = sessionTurns([line('result', 'Done', 3)], all);
    expect(turn?.said?.isResult).toBe(true);
    expect(turn?.spanMs).toBe(0);
  });

  it('shows an output with no waiting call, denials and other lines as tool uses of their own', () => {
    const [turn] = sessionTurns(
      [
        line('assistant_text', 'Go', 0),
        line('tool_result', 'stray', 1),
        line('permission_denied', 'Write denied', 2),
        line('rate_limit', '21%', 3),
      ],
      all,
    );
    expect(turn?.toolUses.map((u) => [u.label, u.isError])).toEqual([
      ['Usage', false],
      ['Denied', true],
      ['Output', false],
    ]);
  });

  it('names a call without a tool name by its first word, and keeps the whole text when that is all it has', () => {
    const [turn] = sessionTurns([line('tool_call', '', 0)], all);
    expect(turn?.toolUses[0]).toMatchObject({ label: '', call: '', summary: '' });
  });

  it('keeps the call whole when the tool name is not at its start', () => {
    const [turn] = sessionTurns([line('tool_call', 'git status', 0, { toolName: 'Bash' })], all);
    expect(turn?.toolUses[0]).toMatchObject({ label: 'Bash', call: 'git status' });
  });

  it('cuts a long first line for the summary', () => {
    const [turn] = sessionTurns([line('assistant_text', `\n${'x'.repeat(200)}`, 0)], all);
    expect(turn?.said?.firstLine).toBe(`${'x'.repeat(140)}…`);
  });

  it('with errors only, keeps turns with failed tool uses and only those uses', () => {
    const narrowed = sessionTurns(session, { errorsOnly: true, search: '' });
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0]?.toolUses.map((u) => u.output)).toEqual(['no such file']);
  });

  it('with a search, keeps every tool use of a turn whose words match, and only matching uses otherwise', () => {
    expect(sessionTurns(session, { errorsOnly: false, search: ' LINT ' }).map((t) => t.toolUses.length)).toEqual([1]);
    const byOutput = sessionTurns(session, { errorsOnly: false, search: 'contents' });
    expect(byOutput.map((t) => t.toolUses.map((u) => u.output))).toEqual([['a contents']]);
    expect(sessionTurns(session, { errorsOnly: false, search: 'nothing like it' })).toEqual([]);
  });
});

describe('sessionTotals', () => {
  it('counts turns, tool calls and failed tool uses before any filter', () => {
    expect(sessionTotals(session)).toEqual({ turns: 3, tools: 4, errors: 1 });
  });
});

describe('turnMeta', () => {
  it('says how many tools, any errors, and how long', () => {
    const [latest, earlier] = sessionTurns(session, all);
    expect(latest && turnMeta(latest)).toBe('1 tool · 1s');
    expect(earlier && turnMeta(earlier)).toBe('3 tools · 1 error · 6s');
  });
});

describe('toolUseTime', () => {
  const [latest, earlier] = sessionTurns(session, all);

  it('counts a waiting call up to now', () => {
    const use = latest?.toolUses[0];
    expect(use && toolUseTime(use, at(41))).toBe('30s');
  });

  it('gives a finished call its own time, and nothing for a line that is not a call', () => {
    const use = earlier?.toolUses[2];
    expect(use && toolUseTime(use, at(59))).toBe('2s');
    const start = sessionTurns(session, all)[2]?.toolUses[0];
    expect(start && toolUseTime(start, at(59))).toBe('');
  });
});

describe('plural and clockTime', () => {
  it('words a count and a time of day', () => {
    expect(plural(1, 'turn')).toBe('1 turn');
    expect(plural(2, 'turn')).toBe('2 turns');
    expect(clockTime(at(5))).toMatch(/\d{2}.\d{2}.\d{2}/);
  });
});
