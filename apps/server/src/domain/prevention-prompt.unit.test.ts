import { describe, expect, it } from 'vitest';
import type { SessionLineView } from '@agent-board/events';
import type { Card } from './card.js';
import { backlogCard, runningCard } from './fixtures.test.js';
import {
  buildAnalysisPrompt,
  OPEN_CARDS_MAX,
  PREVENTION_CAP,
  transcript,
  TRANSCRIPT_MAX,
} from './prevention-prompt.js';

function line(id: string, kind: SessionLineView['kind'], text: string, extra: Partial<SessionLineView> = {}) {
  return { id, kind, text, taskId: 't', at: 'now', ...extra };
}

const AGENT = {
  name: 'checker',
  role: 'Check it in the browser.\n',
  settings: '{"tools":["Read"],"mcp":["playwright"]}',
  servers: [{ name: 'playwright', file: '{"args":["--allowed-origins","{{port}}"]}' }],
};

describe('buildAnalysisPrompt', () => {
  it('gives the failure, the agent, its tool servers, the session, the open cards and earlier prevention cards', () => {
    const failed = { ...runningCard(), title: 'Attach files', goal: 'Let the user attach files' };
    const done: Card = { ...backlogCard(), id: 'done-1', column: 'done' };
    const archived: Card = { ...backlogCard(), id: 'gone-1', away: { kind: 'deleted', at: 'then' } };
    const made: Card = {
      ...backlogCard(),
      id: 'made-1',
      title: 'One origin',
      prevention: { cardId: 'old', taskId: 'old-t', key: 'checker-browser-one-origin' },
    };
    const prompt = buildAnalysisPrompt({
      failed,
      taskTitle: 'Check the upload',
      failure: { kind: 'turn_limit', turns: 61, limit: 60 },
      lines: [
        line('1.0', 'init', 'session started'),
        line('2.0', 'tool_call', 'nohup npm run dev &', { toolName: 'Bash' }),
        line('3.0', 'tool_result', "nohup: can't\n detach", { isError: true }),
        line('4.0', 'rate_limit', 'used 30%'),
      ],
      agent: AGENT,
      cards: [failed, done, archived, made],
      base: 'main',
      commit: 'cb7c367',
    });
    expect(prompt).toContain('A task on the Agent Board failed: turn_limit.');
    expect(prompt).toContain(`propose at most ${String(PREVENTION_CAP)} cards`);
    expect(prompt).toContain('read-only checkout of main at cb7c367');
    expect(prompt).toContain('<failed_card title="Attach files">\nLet the user attach files');
    expect(prompt).toContain('"turns":61');
    expect(prompt).toContain('<failed_task agent="checker" title="Check the upload">');
    expect(prompt).toContain('<agent_role>\nCheck it in the browser.\n</agent_role>');
    expect(prompt).toContain('<tool_server name="playwright">');
    expect(prompt).toContain("[2.0] tool_call Bash nohup npm run dev &\n[3.0] tool_result (error) nohup: can't detach");
    expect(prompt).not.toContain('session started');
    expect(prompt).not.toContain('used 30%');
    expect(prompt).toContain(`- ${failed.id} [running] Attach files: Let the user attach files`);
    expect(prompt).not.toContain('- done-1');
    expect(prompt).toContain('- made-1 [backlog] key checker-browser-one-origin: One origin');
    expect(prompt).not.toContain('gone-1');
    expect(prompt).toContain('<analysis>');
  });

  it('says when there are no open or prevention cards, and keeps only the newest open cards', () => {
    const empty = buildAnalysisPrompt({
      failed: runningCard(),
      taskTitle: 't',
      failure: { kind: 'time_limit', elapsedMs: 1, limitMs: 1 },
      lines: [],
      agent: { ...AGENT, servers: [] },
      cards: [],
      base: 'main',
      commit: 'c',
    });
    expect(empty).toContain('<open_cards>\n(none)\n</open_cards>');
    expect(empty).toContain('<prevention_cards>\n(none)\n</prevention_cards>');
    const many = Array.from({ length: OPEN_CARDS_MAX + 1 }, (_, i) => ({ ...backlogCard(), id: `c${String(i)}` }));
    const full = buildAnalysisPrompt({
      failed: runningCard(),
      taskTitle: 't',
      failure: { kind: 'time_limit', elapsedMs: 1, limitMs: 1 },
      lines: [],
      agent: AGENT,
      cards: [...many, { ...backlogCard(), id: 'long', goal: 'g'.repeat(400) }],
      base: 'main',
      commit: 'c',
    });
    expect(full).not.toContain('- c0 ');
    expect(full).not.toContain('- c1 ');
    expect(full).toContain('- c2 ');
    expect(full).toContain(`- long [backlog] Add route: ${'g'.repeat(300)}\n`);
  });
});

describe('transcript', () => {
  it('keeps the start and the end of a long session and says how much of the middle it left out', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => line(`${String(i)}.0`, 'tool_call', 'x'.repeat(60)));
    const text = transcript(lines);
    expect(text.length).toBeLessThan(TRANSCRIPT_MAX + 100);
    expect(text.startsWith('[0.0] tool_call')).toBe(true);
    expect(text.endsWith('x'.repeat(60))).toBe(true);
    expect(text).toContain('[1999.0] tool_call');
    expect(text).toMatch(/\[… \d+ characters of the middle left out …\]/);
  });
});
