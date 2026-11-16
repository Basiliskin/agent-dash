import { describe, expect, it } from 'vitest';
import { DomainError } from './domain-error.js';
import { readAnalysis } from './prevention-answer.js';

const LINES = new Set(['4387.0', '4403.0']);

function proposal(key: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    key,
    title: `Fix ${key}`,
    goal: 'Let the browser reach the server.',
    evidence: [{ line: '4387.0', why: 'Blocked by --allowed-origins' }],
    changes: [{ file: 'tools/playwright.json', lines: '3-9', what: 'Allow one origin' }],
    whyMainLacksIt: 'Main still allows only {{port}}.',
    proof: { kind: 'test', how: 'A unit test over the tool config' },
    ...overrides,
  };
}

function answer(body: unknown): string {
  return `Here it is.\n<analysis>${JSON.stringify(body)}</analysis>`;
}

describe('readAnalysis', () => {
  it('reads proposals and the dropped ideas, trimming text and taking numbered lines as ids', () => {
    const read = readAnalysis(
      answer({
        proposals: [proposal('checker-browser-one-origin', { title: '  One origin  ' })],
        dropped: [
          { idea: 'Allow browser_run_code_unsafe', key: 'run-code', why: 'It runs any code', duplicateOf: 'c9' },
          { idea: 'No reason given' },
          'not an idea',
        ],
      }),
      LINES,
    );
    expect(read.proposals).toEqual([
      {
        key: 'checker-browser-one-origin',
        title: 'One origin',
        goal: 'Let the browser reach the server.',
        evidence: [{ line: '4387.0', why: 'Blocked by --allowed-origins' }],
        changes: [{ file: 'tools/playwright.json', lines: '3-9', what: 'Allow one origin' }],
        whyMainLacksIt: 'Main still allows only {{port}}.',
        proof: { kind: 'test', how: 'A unit test over the tool config' },
      },
    ]);
    expect(read.dropped).toEqual([
      { idea: 'Allow browser_run_code_unsafe', key: 'run-code', why: 'It runs any code', duplicateOf: 'c9' },
    ]);
    const numbered = readAnalysis(
      answer({ proposals: [proposal('a', { evidence: [{ line: 7, why: 'w' }] })] }),
      new Set(['7']),
    );
    expect(numbered.proposals[0]?.evidence).toEqual([{ line: '7', why: 'w' }]);
  });

  it('drops a proposal with a bad key, a missing field or evidence the session does not have, saying why', () => {
    const read = readAnalysis(
      answer({
        proposals: [
          proposal('Not Kebab'),
          proposal('x'.repeat(61)),
          proposal('no-goal', { goal: ' ' }),
          proposal('no-title', { title: undefined }),
          proposal('bad-evidence', { evidence: [{ line: '1.0' }] }),
          proposal('no-changes', { changes: [] }),
          proposal('bad-change', { changes: ['x'] }),
          proposal('half-change', { changes: [{ file: 'a.ts', lines: '1' }] }),
          proposal('bad-proof', { proof: { kind: 'maybe', how: 'x' } }),
          proposal('no-proof', { proof: 'x' }),
          proposal('unknown-line', { evidence: [{ line: '9.0', why: 'w' }] }),
          { title: 'Keyless' },
          7,
        ],
      }),
      LINES,
    );
    expect(read.proposals).toEqual([]);
    expect(read.dropped.map((d) => d.why)).toEqual([
      'Left out: its key is not kebab-case of at most 60 characters',
      'Left out: its key is not kebab-case of at most 60 characters',
      'Left out: its goal is missing',
      'Left out: its title is missing',
      'Left out: its evidence is missing',
      'Left out: its changes is missing',
      'Left out: its changes is missing',
      'Left out: its changes is missing',
      'Left out: its proof is missing',
      'Left out: its proof is missing',
      'Left out: its evidence names line 9.0, which the failed session does not have',
      'Left out: its key is not kebab-case of at most 60 characters',
      'Left out: its key is not kebab-case of at most 60 characters',
    ]);
    expect(read.dropped[3]).toMatchObject({ idea: 'no-title', key: 'no-title' });
    expect(read.dropped[11]).toEqual({ idea: 'Keyless', why: expect.any(String) as string });
    expect(read.dropped[12]?.idea).toBe('An idea with no title');
  });

  it('cannot read an answer without the object, with bad JSON, or without a list of proposals', () => {
    for (const text of ['No tags here', '<analysis>{not json</analysis>', '<analysis>[1]</analysis>', answer({})]) {
      expect(() => readAnalysis(text, LINES)).toThrow(DomainError);
    }
    expect(readAnalysis(answer({ proposals: [] }), LINES)).toEqual({ proposals: [], dropped: [] });
  });
});
