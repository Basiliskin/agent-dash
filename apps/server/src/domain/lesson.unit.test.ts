import { describe, expect, it } from 'vitest';
import type { Lesson } from './card.js';
import { DomainError } from './card.js';
import { finishedChain, laterContext } from './fixtures.test.js';
import { buildLessonPrompt, lessonDrafted, readLessonDraft } from './lesson.js';

const ROLE = 'You build what the card asks for.\n';
const note = { done: 'Added it', found: 'Nothing', left: 'Docs', risks: 'None' };

describe('buildLessonPrompt', () => {
  it('gives the goal, the comment, the handoff note when there is one, and the current instructions', () => {
    const prompt = buildLessonPrompt({
      agent: 'builder',
      role: ROLE,
      goal: 'Add GET /hello',
      comment: 'Run the tests',
      handoffNote: note,
    });
    expect(prompt).toContain('<task_goal>\nAdd GET /hello\n</task_goal>');
    expect(prompt).toContain('<rejection_comment>\nRun the tests\n</rejection_comment>');
    expect(prompt).toContain('## Done\nAdded it\n## Found\nNothing\n## Left\nDocs\n## Risks\nNone');
    expect(prompt).toContain('<current_instructions>\nYou build what the card asks for.\n</current_instructions>');
    expect(buildLessonPrompt({ agent: 'builder', role: ROLE, goal: 'G', comment: 'C' })).not.toContain(
      '<handoff_note>',
    );
  });
});

describe('readLessonDraft', () => {
  it('reads a proposed change with its reason and note', () => {
    const text =
      '<decision>Change</decision>\n<why>Test first.</why>\n<note>Raise maxTurns.</note>\n<instructions>\nNew role.\n</instructions>';
    expect(readLessonDraft(text, ROLE)).toEqual({
      kind: 'proposed',
      baseRole: ROLE,
      role: 'New role.\n',
      why: 'Test first.',
      note: 'Raise maxTurns.',
    });
  });

  it('reads no change, including instructions that only differ in surrounding whitespace', () => {
    expect(readLessonDraft('<decision>no change</decision><why>About this card only.</why>', ROLE)).toEqual({
      kind: 'no_change',
      reason: 'About this card only.',
    });
    const same = `<decision>change</decision><why>W</why><instructions>  ${ROLE}  </instructions>`;
    expect(readLessonDraft(same, ROLE)).toEqual({ kind: 'no_change', reason: 'W' });
  });

  it('refuses an answer without a decision or reason, or a change without instructions', () => {
    expect(() => readLessonDraft('I think the agent should test more.', ROLE)).toThrow(DomainError);
    expect(() => readLessonDraft('<decision>maybe</decision><why>W</why>', ROLE)).toThrow(DomainError);
    expect(() => readLessonDraft('<decision>change</decision><why> </why>', ROLE)).toThrow(DomainError);
    expect(() => readLessonDraft('<decision>change</decision><why>W</why>', ROLE)).toThrow(
      'The drafting session’s answer could not be read',
    );
  });
});

describe('lessonDrafted', () => {
  const card = finishedChain();
  const lesson: Lesson = {
    id: 'l1',
    cardId: card.id,
    taskId: 't',
    agent: 'builder',
    comment: 'Run the tests',
    status: 'drafting',
    requestedAt: 'then',
  };

  it('records a proposed change, no change, or a failure, with the matching status and event', () => {
    const ctx = laterContext();
    const proposed = { kind: 'proposed', baseRole: ROLE, role: 'New', why: 'Test first.', costUsd: 0.004 } as const;
    const change = lessonDrafted(card, lesson, proposed, ctx);
    expect(change.card).toBe(card);
    expect(change.lessons).toEqual([{ ...lesson, status: 'proposed', draft: proposed }]);
    expect(change.events).toEqual([
      {
        id: change.events[0]?.id,
        type: 'lesson.drafted',
        at: ctx.at,
        cardId: card.id,
        actor: { kind: 'server' },
        lessonId: 'l1',
        agent: 'builder',
        outcome: 'proposed',
        why: 'Test first.',
        costUsd: 0.004,
      },
    ]);

    const none = lessonDrafted(card, lesson, { kind: 'no_change', reason: 'Card only.', costUsd: 0.002 }, ctx);
    expect(none.lessons?.[0]?.status).toBe('no_change');
    expect(none.events[0]).toMatchObject({ type: 'lesson.drafted', outcome: 'no_change', why: 'Card only.' });

    const failed = lessonDrafted(card, lesson, { kind: 'failed', message: 'claude exited with 1' }, ctx);
    expect(failed.lessons?.[0]?.status).toBe('draft_failed');
    expect(failed.events[0]).toMatchObject({ type: 'lesson.draft_failed', message: 'claude exited with 1' });
  });

  it('refuses a lesson that is no longer drafting', () => {
    expect(() =>
      lessonDrafted(card, { ...lesson, status: 'proposed' }, { kind: 'failed', message: 'x' }, laterContext()),
    ).toThrow('Lesson l1 is not drafting');
  });
});
