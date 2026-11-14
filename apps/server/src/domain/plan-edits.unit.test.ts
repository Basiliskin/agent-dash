import { describe, expect, it } from 'vitest';
import { PLAN_EDIT_INSTRUCTIONS, readPlanEdits } from './plan-edits.js';

const NOTE = '## Done\nd\n## Found\nf\n## Left\nl\n## Risks\nr';

describe('readPlanEdits', () => {
  it('finds no edits in a message without the section', () => {
    expect(readPlanEdits(NOTE)).toEqual({ ok: true, edits: [], rest: NOTE });
  });

  it('reads every kind of edit and takes the section out of the message', () => {
    const text = [
      NOTE,
      '',
      '## Plan edits',
      '- add Builder after 2: Write the migration. Reason: the schema changes first.',
      '* add reviewer: Check the docs. Reason: they changed too',
      '1. split 3 into builder: Do the API; builder: Do the UI. Reason: too big for one task.',
      '2) reorder 4, 3. Reason: the UI needs the API.',
      '- cancel 5. Reason: nothing left to check.',
      '',
    ].join('\n');
    const read = readPlanEdits(text);
    expect(read).toEqual({
      ok: true,
      rest: `${NOTE}\n`,
      edits: [
        {
          kind: 'add',
          task: { agent: 'builder', title: 'Write the migration' },
          after: 2,
          reason: 'the schema changes first.',
        },
        { kind: 'add', task: { agent: 'reviewer', title: 'Check the docs' }, reason: 'they changed too' },
        {
          kind: 'split',
          position: 3,
          into: [
            { agent: 'builder', title: 'Do the API' },
            { agent: 'builder', title: 'Do the UI' },
          ],
          reason: 'too big for one task.',
        },
        { kind: 'reorder', order: [4, 3], reason: 'the UI needs the API.' },
        { kind: 'cancel', position: 5, reason: 'nothing left to check.' },
      ],
    });
  });

  it('keeps what follows the section, and reads "None" as no edits', () => {
    const text = `**Plan edits:**\nNone.\n\n## Done\nd`;
    expect(readPlanEdits(text)).toEqual({ ok: true, edits: [], rest: '## Done\nd' });
  });

  it('reads an add whose position is followed by more words before the colon', () => {
    const line = '- add reviewer after 3, to run after the new builder task: Review the fixes. Reason: nobody has';
    expect(readPlanEdits(`## Plan edits\n${line}`)).toMatchObject({
      ok: true,
      edits: [{ kind: 'add', after: 3, task: { agent: 'reviewer', title: 'Review the fixes' }, reason: 'nobody has' }],
    });
  });

  it('uses the last "Reason:" so a title may mention reasons', () => {
    const read = readPlanEdits('## Plan edits\n- add builder: Log the reason: why. Reason: debugging');
    expect(read).toMatchObject({ ok: true, edits: [{ task: { title: 'Log the reason: why' }, reason: 'debugging' }] });
  });

  it.each([
    ['shuffle 2. Reason: fun', 'an unknown edit'],
    ['cancel 2', 'an edit without a reason'],
    ['cancel 2. Reason:', 'an empty reason'],
    ['split 2 into the API. Reason: x', 'a split part without an agent'],
    ['reorder 3. Reason: x', 'a reorder of one task'],
  ])('refuses %s (%s)', (line) => {
    expect(readPlanEdits(`## Plan edits\n- ${line}`)).toEqual({
      ok: false,
      message: `Cannot read the plan edit "${line}"`,
    });
  });

  it('tells the agent every form the parser reads', () => {
    for (const verb of ['add', 'split', 'reorder', 'cancel']) {
      expect(PLAN_EDIT_INSTRUCTIONS.some((line) => line.startsWith(`- ${verb} `))).toBe(true);
    }
  });
});
