import { describe, expect, it } from 'vitest';
import type { Lesson } from './card.js';
import { DomainError } from './card.js';
import { finishedChain, laterContext } from './fixtures.test.js';
import {
  acceptLesson,
  buildLessonPrompt,
  discardLesson,
  lessonDrafted,
  readLessonDraft,
  redraftLesson,
} from './lesson.js';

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

describe('deciding on a lesson', () => {
  const card = finishedChain();
  const draft = { kind: 'proposed', baseRole: ROLE, role: 'New role.\n', why: 'Test first.', costUsd: 0.004 } as const;
  const proposed: Lesson = {
    id: 'l1',
    cardId: card.id,
    taskId: 't',
    agent: 'builder',
    comment: 'Run the tests',
    status: 'proposed',
    requestedAt: 'then',
    handoffNote: note,
    draft,
  };

  it('accepts a proposal while role.md still reads as drafted, recording before and after', () => {
    const ctx = laterContext();
    const accepted = acceptLesson(card, proposed, ROLE, ctx);
    expect(accepted.role).toBe('New role.\n');
    expect(accepted.lesson).toEqual({ ...proposed, status: 'accepted' });
    expect(accepted.lessons).toEqual([accepted.lesson]);
    expect(accepted.events).toEqual([
      {
        id: accepted.events[0]?.id,
        type: 'lesson.accepted',
        at: ctx.at,
        cardId: card.id,
        actor: { kind: 'user' },
        lessonId: 'l1',
        agent: 'builder',
        before: ROLE,
        after: 'New role.\n',
      },
    ]);
  });

  it('refuses to accept when role.md changed since the draft, or when there is no proposal', () => {
    expect(() => acceptLesson(card, proposed, 'Edited by hand.\n', laterContext())).toThrow(
      "builder's instructions changed since this lesson was drafted. Draft it again.",
    );
    expect(() => acceptLesson(card, { ...proposed, status: 'accepted' }, ROLE, laterContext())).toThrow(
      'Cannot accept lesson l1: it is accepted',
    );
    const noChange: Lesson = {
      ...proposed,
      status: 'no_change',
      draft: { kind: 'no_change', reason: 'r', costUsd: 0 },
    };
    expect(() => acceptLesson(card, noChange, ROLE, laterContext())).toThrow(DomainError);
    expect(() => acceptLesson(card, { ...proposed, draft: noChange.draft ?? draft }, ROLE, laterContext())).toThrow(
      DomainError,
    );
  });

  it('sets aside a proposal, no change or a failed draft, but nothing already decided or drafting', () => {
    for (const status of ['proposed', 'no_change', 'draft_failed'] as const) {
      const discarded = discardLesson(card, { ...proposed, status }, laterContext());
      expect(discarded.lesson.status).toBe('discarded');
      expect(discarded.lessons).toEqual([discarded.lesson]);
      expect(discarded.events[0]).toMatchObject({ type: 'lesson.discarded', from: status, actor: { kind: 'user' } });
    }
    expect(() => discardLesson(card, { ...proposed, status: 'discarded' }, laterContext())).toThrow(
      'Cannot discard lesson l1: it is discarded',
    );
  });

  it('sends a lesson back to drafting without its draft, keeping the comment and handoff note', () => {
    const redraft = redraftLesson(card, proposed, laterContext());
    expect(redraft.lesson).toEqual({
      id: 'l1',
      cardId: card.id,
      taskId: 't',
      agent: 'builder',
      comment: 'Run the tests',
      status: 'drafting',
      requestedAt: 'then',
      handoffNote: note,
    });
    expect(redraft.lessons).toEqual([redraft.lesson]);
    expect(redraft.events[0]).toMatchObject({ type: 'lesson.redraft_requested', lessonId: 'l1', agent: 'builder' });
    const bare: Lesson = {
      id: 'l1',
      cardId: card.id,
      taskId: 't',
      agent: 'builder',
      comment: 'c',
      status: 'draft_failed',
      requestedAt: 'then',
    };
    expect(redraftLesson(card, bare, laterContext()).lesson).not.toHaveProperty('handoffNote');
    expect(() => redraftLesson(card, { ...proposed, status: 'drafting' }, laterContext())).toThrow(
      'Cannot draft again lesson l1: it is drafting',
    );
  });
});
