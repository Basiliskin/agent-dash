import { describe, expect, it } from 'vitest';
import { buildRoutineWriterPrompt, readRoutineWriterReply } from './routine-writer.js';

const DRAFT = { name: 'morning', title: 'Morning', cron: '0 9 * * *', instructions: 'Reviews in acme/shop' };
const INPUT = {
  role: 'You are the routine writer.\n',
  messages: [
    { from: 'writer', text: 'What should I watch?' },
    { from: 'user', text: 'My reviews' },
  ],
  sources: { connected: ['github'], notConnected: [], failed: [] },
  taken: ['evening'],
  now: new Date('2026-12-26T09:00:00Z'),
} as const;

describe('buildRoutineWriterPrompt', () => {
  it('tells the writer its role, the talk, the draft on the page, what is connected and the names taken', () => {
    const prompt = buildRoutineWriterPrompt({ ...INPUT, draft: DRAFT });
    expect(prompt).toMatch(/^You are the routine writer\.\n/);
    expect(prompt).toContain('You: What should I watch?\n\nUser: My reviews');
    expect(prompt).toContain('"instructions": "Reviews in acme/shop"');
    expect(prompt).toContain('- Connected: GitHub.\n- Names already taken: evening.');
  });

  it('says when nothing is connected, drafted or taken, and why each account is missing', () => {
    const notConnected = [{ source: 'jira' as const, what: 'Jira is not connected.', steps: [] }];
    const failed = [{ source: 'github' as const, what: 'GitHub could not be read.', steps: [] }];
    const sources = { connected: [], notConnected, failed };
    const prompt = buildRoutineWriterPrompt({ ...INPUT, sources, taken: [] });
    expect(prompt).toContain(
      '- Connected: nothing yet.\n- Jira is not connected.\n- GitHub could not be read.\n- Names already taken: none.',
    );
    expect(prompt).toContain('None yet.');
  });
});

describe('readRoutineWriterReply', () => {
  const reply = (value: unknown) => readRoutineWriterReply(`Sure.<reply>${JSON.stringify(value)}</reply>`);

  it('reads a question, and a draft with the defaults filled in', () => {
    expect(reply({ say: ' Which repos? ' })).toEqual({ text: 'Which repos?' });
    expect(reply({ say: 'Which repos?', draft: null })).toEqual({ text: 'Which repos?' });
    expect(reply({ say: 'Here it is', draft: DRAFT })).toEqual({
      text: 'Here it is',
      draft: { ...DRAFT, model: 'sonnet', costLimitUsd: 1 },
    });
  });

  it.each([
    [{ ...DRAFT, cron: 'daily' }, 'needs five fields'],
    [{ ...DRAFT, tools: ['Bash'] }, '"tools" is not a routine\'s field'],
    [{ ...DRAFT, name: 7 }, 'A name needs lowercase letters'],
    ['morning', 'it is not an object'],
  ])('leaves out the draft %j and says why', (draft, why) => {
    const read = reply({ say: 'Here it is', draft });
    expect(read).not.toHaveProperty('draft');
    expect(read.text).toContain('Here it is\n\n(The draft could not be used: ');
    expect(read.text).toContain(why);
  });

  it.each(['Hello', '<reply>{</reply>', '<reply>7</reply>', '<reply>{}</reply>', '<reply>{"say":" "}</reply>'])(
    'refuses the answer %j',
    (text) => {
      expect(() => readRoutineWriterReply(text)).toThrow('could not be read. Send your message again.');
    },
  );
});
