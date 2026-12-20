import { describe, expect, it } from 'vitest';
import { HANDOFF, context, runningCard } from './fixtures.test.js';
import { parseHandoffNote } from './handoff-note.js';
import {
  CHECK_OUTPUT_LINES,
  DEFAULT_CHECK_MINUTES,
  MAX_CHECK_MINUTES,
  checkFinding,
  checkOutcome,
  checkPrompt,
  checkRan,
  checkStarted,
  lastLines,
  projectCheck,
  withCheckFinding,
  type CheckRun,
} from './project-check.js';

const FAILED: CheckRun = {
  command: 'npm run test:e2e',
  passed: false,
  exitCode: 1,
  durationMs: 125_000,
  output: 'Running 12 tests\n  ✘ join.spec.ts › a wrong code\n1 failed\n',
};
const PASSED: CheckRun = { ...FAILED, passed: true, exitCode: 0, durationMs: 40_000, output: '12 passed' };

function note(): NonNullable<ReturnType<typeof withCheckFinding>> {
  const read = parseHandoffNote(HANDOFF);
  if (!read.ok) throw new Error('the fixture note reads');
  return read.note;
}

describe('projectCheck', () => {
  it('trims the command and takes 15 minutes unless told otherwise', () => {
    expect(projectCheck({ command: '  npm run test:e2e ' })).toEqual({
      command: 'npm run test:e2e',
      timeoutMinutes: DEFAULT_CHECK_MINUTES,
    });
    expect(projectCheck({ command: 'make e2e', timeoutMinutes: MAX_CHECK_MINUTES }).timeoutMinutes).toBe(120);
  });

  it('refuses no command, several lines, and a time limit that is not 1 to 120 whole minutes', () => {
    expect(() => projectCheck({ command: ' ' })).toThrow('A check needs a command');
    expect(() => projectCheck({ command: 'npm test\nnpm run e2e' })).toThrow('join several commands with &&');
    for (const bad of [0, 121, 1.5, Number.NaN]) {
      expect(() => projectCheck({ command: 'npm test', timeoutMinutes: bad })).toThrow('1 to 120');
    }
  });
});

describe('lastLines', () => {
  it('keeps the last lines, without the blank ones at the end', () => {
    expect(lastLines('a\nb\nc\n\n', 2)).toBe('b\nc');
    expect(lastLines('', 2)).toBe('');
  });
});

describe('checkOutcome', () => {
  it('says how the check ended and how long it took', () => {
    expect(checkOutcome(PASSED)).toBe('passed in 40s');
    expect(checkOutcome(FAILED)).toBe('failed with exit code 1 after 2m 5s');
    expect(checkOutcome({ ...FAILED, durationMs: 5_703_000 })).toBe('failed with exit code 1 after 1h 35m');
    expect(checkOutcome({ ...FAILED, exitCode: null })).toBe('was stopped after 2m 5s');
    expect(checkOutcome({ ...FAILED, exitCode: null, timedOut: true, durationMs: 900_000 })).toBe(
      'was stopped after 15m 0s, its time limit',
    );
  });
});

describe('checkFinding', () => {
  it('names the command, how it ended and the end of its output', () => {
    const finding = checkFinding(FAILED);
    expect(finding).toContain("The project's check `npm run test:e2e` failed with exit code 1 after 2m 5s.");
    expect(finding).toContain('outside the sandbox');
    expect(finding).toContain('```\nRunning 12 tests\n  ✘ join.spec.ts › a wrong code\n1 failed\n```');
  });

  it('quotes at most the last 60 lines, and says when there was no output', () => {
    const long = Array.from({ length: 100 }, (_, i) => `line ${String(i + 1)}`).join('\n');
    const finding = checkFinding({ ...FAILED, output: long });
    expect(finding).toContain('line 41\n');
    expect(finding).not.toContain('line 40\n');
    expect(checkFinding({ ...FAILED, output: '  \n' })).toContain('It printed nothing.');
  });
});

describe('withCheckFinding', () => {
  it('puts a failed check first among the blocking findings, and leaves the note alone when it passed', () => {
    expect(withCheckFinding(note(), PASSED)).toEqual(note());
    expect(withCheckFinding(note(), FAILED).blocking).toEqual([checkFinding(FAILED)]);
    const found = { ...note(), blocking: ['The route skips the owner check'] };
    expect(withCheckFinding(found, FAILED).blocking).toEqual([checkFinding(FAILED), 'The route skips the owner check']);
  });
});

describe('check events', () => {
  it('records the start and what the check did, with its output cut to the last 200 lines', () => {
    const card = runningCard();
    const task = card.tasks[0];
    if (!task) throw new Error('the card has a task');
    expect(checkStarted(card.id, task, 'npm run test:e2e', context())).toMatchObject({
      type: 'task.check_started',
      actor: { kind: 'server' },
      taskId: task.id,
      agent: 'builder',
      from: 'running',
      to: 'running',
      command: 'npm run test:e2e',
    });
    const long = Array.from({ length: CHECK_OUTPUT_LINES + 5 }, (_, i) => String(i)).join('\n');
    const ran = checkRan(card.id, task, { ...FAILED, exitCode: null, timedOut: true, output: long }, context());
    expect(ran).toMatchObject({ type: 'task.check_ran', passed: false, exitCode: null, timedOut: true });
    expect('output' in ran && ran.output.split('\n')).toHaveLength(CHECK_OUTPUT_LINES);
    expect(checkRan(card.id, task, PASSED, context())).not.toHaveProperty('timedOut');
  });
});

describe('checkPrompt', () => {
  it('tells the agent the board runs the check, and not to run it in the sandbox', () => {
    const text = checkPrompt({ command: 'npm run test:e2e', timeoutMinutes: 15 });
    expect(text).toContain('the board runs `npm run test:e2e` in your worktree, outside the sandbox');
    expect(text).toContain('Do not run it yourself');
  });
});
