import { describe, expect, it } from 'vitest';
import { DomainError } from './domain-error.js';
import {
  checkRoutine,
  DEFAULT_ROUTINE_COST_USD,
  DEFAULT_ROUTINE_MODEL,
  readRoutine,
  routineSettings,
} from './routines.js';

const FILE = { cron: '0 9 * * 1-5', title: ' Morning ', instructions: 'My reviews' };

describe('readRoutine', () => {
  it('reads a routine, with Sonnet and $1 unless it sets others', () => {
    expect(readRoutine('morning', FILE)).toEqual({
      name: 'morning',
      title: 'Morning',
      cron: '0 9 * * 1-5',
      instructions: 'My reviews',
      model: DEFAULT_ROUTINE_MODEL,
      costLimitUsd: DEFAULT_ROUTINE_COST_USD,
    });
    expect([DEFAULT_ROUTINE_MODEL, DEFAULT_ROUTINE_COST_USD]).toEqual(['sonnet', 1]);
    const own = { ...FILE, model: 'claude-opus-5-6', costLimitUsd: 2.5 };
    expect(readRoutine('morning', own)).toMatchObject({ model: 'claude-opus-5-6', costLimitUsd: 2.5 });
  });

  it.each([
    [{ ...FILE, title: '' }, 'it needs "title": text'],
    [{ ...FILE, instructions: 7 }, 'it needs "instructions": text'],
    [{ ...FILE, cron: 'daily' }, 'needs five fields'],
    [{ ...FILE, model: '--dangerously-skip-permissions' }, '"model" must be'],
    [{ ...FILE, model: 5 }, '"model" must be'],
    [{ ...FILE, costLimitUsd: 0 }, '"costLimitUsd" must be'],
    [{ ...FILE, costLimitUsd: Infinity }, '"costLimitUsd" must be'],
    [{ ...FILE, costLimitUsd: '1' }, '"costLimitUsd" must be'],
    [{ ...FILE, tools: ['Bash'] }, '"tools" is not a routine\'s field'],
  ])('refuses %j', (fields, reason) => {
    expect(() => readRoutine('morning', fields)).toThrow(reason);
  });
});

describe('checkRoutine', () => {
  it('takes what the file’s reader takes, and refuses the rest, or a name no file could have, as a rule broken', () => {
    const routine = checkRoutine('morning', FILE);
    expect(routine).toEqual(readRoutine('morning', FILE));
    expect(readRoutine('morning', { ...routineSettings(routine) })).toEqual(routine);
    expect(() => checkRoutine('morning', { ...FILE, tools: [] })).toThrow(DomainError);
    expect(() => checkRoutine('../morning', FILE)).toThrow('A name needs lowercase letters');
  });

  it('refuses a name too long for its file', () => {
    expect(checkRoutine('a'.repeat(250), FILE).name).toHaveLength(250);
    expect(() => checkRoutine('a'.repeat(251), FILE)).toThrow('A name can have at most 250 characters');
  });
});
