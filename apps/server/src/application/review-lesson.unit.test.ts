import { describe, expect, it } from 'vitest';
import type { Lesson } from '../domain/card.js';
import { DomainError } from '../domain/card.js';
import { finishedChain } from '../domain/fixtures.test.js';
import { LessonNotFoundError } from './card-access.js';
import { fakeApp, settle } from './fakes.test.js';
import {
  AcceptLessonCommand,
  AcceptLessonHandler,
  DiscardLessonCommand,
  DiscardLessonHandler,
  RedraftLessonCommand,
  RedraftLessonHandler,
} from './review-lesson.js';

function appWithProposal() {
  const app = fakeApp();
  const card = finishedChain();
  const lesson: Lesson = {
    id: 'l1',
    cardId: card.id,
    taskId: card.tasks[0]?.id ?? '',
    agent: 'builder',
    comment: 'Run the tests first',
    status: 'proposed',
    requestedAt: 'then',
    draft: {
      kind: 'proposed',
      baseRole: 'Role of builder.',
      role: 'Run the tests.\n',
      why: 'Test first.',
      costUsd: 0.004,
    },
  };
  app.store.save({ card, events: [], lessons: [lesson] });
  return { ...app, card, lesson };
}

describe(AcceptLessonHandler.name, () => {
  it('writes the proposed role.md, then records the lesson as accepted', async () => {
    const app = appWithProposal();
    const view = await new AcceptLessonHandler(app.cards, app.instructions).execute(new AcceptLessonCommand('l1'));
    expect(view).toMatchObject({ id: 'l1', status: 'accepted', cardTitle: app.card.title });
    expect(await app.instructions.read('builder')).toBe('Run the tests.\n');
    expect(app.store.events.at(-1)).toMatchObject({
      type: 'lesson.accepted',
      before: 'Role of builder.',
      after: 'Run the tests.\n',
    });
  });

  it('refuses when role.md changed since the draft, and records nothing when writing fails', async () => {
    const stale = appWithProposal();
    stale.instructions.roles.set('builder', 'Edited by hand.');
    const handler = new AcceptLessonHandler(stale.cards, stale.instructions);
    await expect(handler.execute(new AcceptLessonCommand('l1'))).rejects.toThrow(DomainError);
    expect(await stale.instructions.read('builder')).toBe('Edited by hand.');
    await expect(handler.execute(new AcceptLessonCommand('nope'))).rejects.toThrow(LessonNotFoundError);

    const full = appWithProposal();
    full.instructions.failWrite = true;
    await expect(
      new AcceptLessonHandler(full.cards, full.instructions).execute(new AcceptLessonCommand('l1')),
    ).rejects.toThrow('disk full');
    expect(full.store.lessons()[0]?.status).toBe('proposed');
    expect(full.store.events).toEqual([]);
  });
});

describe(DiscardLessonHandler.name, () => {
  it('sets the lesson aside and leaves role.md alone', async () => {
    const app = appWithProposal();
    const view = await new DiscardLessonHandler(app.cards).execute(new DiscardLessonCommand('l1'));
    expect(view.status).toBe('discarded');
    expect(await app.instructions.read('builder')).toBe('Role of builder.');
    await expect(new DiscardLessonHandler(app.cards).execute(new DiscardLessonCommand('l1'))).rejects.toThrow(
      DomainError,
    );
  });
});

describe(RedraftLessonHandler.name, () => {
  it('sends the lesson back to drafting, then drafts it against the current role.md', async () => {
    const app = appWithProposal();
    const view = await new RedraftLessonHandler(app.cards, app.drafting).execute(new RedraftLessonCommand('l1'));
    expect(view).toMatchObject({ status: 'drafting' });
    expect(view).not.toHaveProperty('draft');
    await settle();
    expect(app.store.lessons()[0]?.status).toBe('proposed');
    expect(app.drafter.prompts).toHaveLength(1);
  });
});
