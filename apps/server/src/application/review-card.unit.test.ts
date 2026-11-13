import { describe, expect, it } from 'vitest';
import {
  DomainError,
  createCard,
  finishTask,
  moveCardToReady,
  nextTask,
  startCard,
  type Card,
} from '../domain/card.js';
import { fakeApp, type FakeApp } from './fakes.test.js';
import { ApproveCardCommand, ApproveCardHandler, RejectCardCommand, RejectCardHandler } from './review-card.js';

const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';

function cardInReview(app: FakeApp, resultText = HANDOFF): Card {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard({ title: 'T', goal: 'G', repoPath: '/repo', agent: 'builder' }, cards.context()),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(startCard(ready, launcher.plan(ready, nextTask(ready), 'session-1'), cards.context()));
  return cards.save(finishTask(running, { kind: 'succeeded', resultText }, cards.context()));
}

describe(ApproveCardHandler.name, () => {
  it('publishes the branch as a draft pull request, moves the card to Done and removes the worktree', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const task = card.tasks[0];

    const view = await new ApproveCardHandler(app.cards, app.publisher, app.workspaces).execute(
      new ApproveCardCommand(card.id),
    );

    expect(view.column).toBe('done');
    expect(app.publisher.published).toEqual([
      { repoPath: '/repo', branch: task?.branch, title: 'T', body: expect.stringContaining('## Done\n\nA') as unknown },
    ]);
    expect(app.store.get(card.id)?.pullRequestUrl).toBe('https://github.com/o/r/pull/1');
    expect(app.store.events.at(-1)).toMatchObject({
      type: 'card.approved',
      pullRequestUrl: 'https://github.com/o/r/pull/1',
    });
    expect(app.workspaces.removed).toEqual([
      { repoPath: '/repo', worktreePath: task?.worktreePath, branch: task?.branch },
    ]);
  });

  it('keeps the card in Needs review and records nothing when publishing fails', async () => {
    const app = fakeApp();
    app.publisher.fail = true;
    const card = cardInReview(app);
    const before = app.store.events.length;
    await expect(
      new ApproveCardHandler(app.cards, app.publisher, app.workspaces).execute(new ApproveCardCommand(card.id)),
    ).rejects.toThrow('push rejected');
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.store.events).toHaveLength(before);
  });

  it('still approves when the worktree cannot be removed', async () => {
    const app = fakeApp();
    app.workspaces.failRemove = true;
    const card = cardInReview(app);
    const view = await new ApproveCardHandler(app.cards, app.publisher, app.workspaces).execute(
      new ApproveCardCommand(card.id),
    );
    expect(view.column).toBe('done');
  });

  it('refuses a card whose task failed, before publishing anything', async () => {
    const app = fakeApp();
    const card = cardInReview(app, 'no note');
    await expect(
      new ApproveCardHandler(app.cards, app.publisher, app.workspaces).execute(new ApproveCardCommand(card.id)),
    ).rejects.toThrow(DomainError);
    expect(app.publisher.published).toEqual([]);
  });
});

describe(RejectCardHandler.name, () => {
  it('sends the card back to Running and continues the task’s session with the comment', async () => {
    const app = fakeApp();
    const card = cardInReview(app);

    const view = await new RejectCardHandler(app.cards, app.launcher).execute(
      new RejectCardCommand(card.id, 'Use other words'),
    );

    expect(view.column).toBe('running');
    expect(app.store.events.slice(-2).map((e) => e.type)).toEqual(['card.rejected', 'task.reopened']);
    expect(app.runner.started[0]?.spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(app.runner.started[0]?.spec.prompt).toContain('Use other words');
  });

  it('refuses an empty comment and starts nothing', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    await expect(
      new RejectCardHandler(app.cards, app.launcher).execute(new RejectCardCommand(card.id, ' ')),
    ).rejects.toThrow(DomainError);
    expect(app.runner.started).toEqual([]);
  });
});
