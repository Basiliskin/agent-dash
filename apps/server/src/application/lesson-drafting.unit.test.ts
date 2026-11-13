import { describe, expect, it } from 'vitest';
import type { Lesson } from '../domain/card.js';
import { finishedChain } from '../domain/fixtures.test.js';
import { fakeApp, settle } from './fakes.test.js';

function appWithLesson(status: Lesson['status'] = 'drafting', withNote = true) {
  const app = fakeApp();
  const card = finishedChain();
  const lesson: Lesson = {
    id: 'l1',
    cardId: card.id,
    taskId: card.tasks[0]?.id ?? '',
    agent: 'builder',
    comment: 'Run the tests first',
    status,
    requestedAt: 'then',
    ...(withNote ? { handoffNote: { done: 'Built it', found: 'f', left: 'l', risks: 'r' } } : {}),
  };
  app.store.save({ card, events: [], lessons: [lesson] });
  return { ...app, card, lesson };
}

describe('LessonDrafting', () => {
  it('drafts from the comment, the goal, the handoff note and the agent’s role, and records the proposal', async () => {
    const { drafting, drafter, store, lesson, card } = appWithLesson();
    await drafting.draft(lesson);
    expect(drafter.prompts[0]).toContain('Run the tests first');
    expect(drafter.prompts[0]).toContain(card.goal);
    expect(drafter.prompts[0]).toContain('Built it');
    expect(drafter.prompts[0]).toContain('Role of builder.');
    expect(store.lessons()[0]).toMatchObject({
      status: 'proposed',
      draft: {
        kind: 'proposed',
        baseRole: 'Role of builder.',
        role: 'Run the tests.\n',
        why: 'Run the tests first.',
        costUsd: 0.004,
      },
    });
    expect(store.events.at(-1)).toMatchObject({ type: 'lesson.drafted', cardId: card.id, outcome: 'proposed' });
  });

  it('records a failure when the session fails, its answer cannot be read, or the agent is gone', async () => {
    const failing = appWithLesson();
    failing.drafter.fail = true;
    await failing.drafting.draft(failing.lesson);
    expect(failing.store.lessons()[0]?.draft).toEqual({ kind: 'failed', message: 'claude exited with 1' });

    const unreadable = appWithLesson();
    unreadable.drafter.answer = { text: 'Sure, here you go.', costUsd: 0.001 };
    await unreadable.drafting.draft(unreadable.lesson);
    expect(unreadable.store.lessons()[0]?.status).toBe('draft_failed');

    const gone = appWithLesson();
    await gone.drafting.draft({ ...gone.lesson, agent: 'nobody' });
    expect(gone.store.lessons()[0]?.draft).toMatchObject({ kind: 'failed' });
    expect(gone.drafter.prompts).toEqual([]);

    const odd = appWithLesson();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a dependency may reject with plain text
    odd.drafter.draft = () => Promise.reject('plain text');
    await odd.drafting.draft(odd.lesson);
    expect(odd.store.lessons()[0]?.draft).toEqual({ kind: 'failed', message: 'plain text' });
  });

  it('drafts again, at start, the lessons still drafting, and only those', async () => {
    const drafting = appWithLesson('drafting', false);
    drafting.drafting.onApplicationBootstrap();
    await settle();
    expect(drafting.store.lessons()[0]?.status).toBe('proposed');
    expect(drafting.drafter.prompts[0]).not.toContain('<handoff_note>');

    const proposed = appWithLesson('proposed');
    proposed.drafting.onApplicationBootstrap();
    await settle();
    expect(proposed.drafter.prompts).toEqual([]);
  });
});
