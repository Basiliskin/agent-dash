import { describe, expect, it } from 'vitest';
import type { NewTask } from '@agent-board/events';
import { DomainError, createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { ApproveCardCommand, ApproveCardHandler, RejectCardCommand, RejectCardHandler } from './review-card.js';

const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';

const BUILD: NewTask[] = [
  { agent: 'builder', title: 'Build' },
  { agent: 'reviewer', title: 'Review' },
];

function cardInReview(app: FakeApp, resultText = HANDOFF, tasks: NewTask[] = BUILD.slice(0, 1)): Card {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, cards.context()),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
  return cards.save(finishTask(running, { kind: 'succeeded', resultText }, cards.context(), RULES));
}

const RULES = {
  isAgent: () => true,
  workspaceFor: () => ({ sessionId: 's2', worktreePath: '/wt/2', branch: 'task/2' }),
  reportWritten: false,
};

/** A builder → reviewer card whose reviewer finished too. */
function chainInReview(app: FakeApp): Card {
  const running = cardInReview(app, HANDOFF, BUILD);
  return app.cards.save(finishTask(running, { kind: 'succeeded', resultText: HANDOFF }, app.cards.context(), RULES));
}

function approve(app: FakeApp): ApproveCardHandler {
  return new ApproveCardHandler(app.cards, app.publisher, app.launcher, app.policy);
}

function reject(app: FakeApp): RejectCardHandler {
  return new RejectCardHandler(app.cards, app.launcher, app.policy, app.drafting);
}

describe(ApproveCardHandler.name, () => {
  it('publishes the branch as a draft pull request, moves the card to Done and removes the worktree', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const task = card.tasks[0];

    const view = await approve(app).execute(new ApproveCardCommand(card.id));

    expect(view.column).toBe('done');
    expect(app.publisher.published).toEqual([
      {
        repoPath: '/repo',
        branch: task?.branch,
        title: 'T',
        body: expect.stringContaining('## Done\n\nA') as unknown,
      },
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

  it('approves general work to Done without publishing, keeping its folder', async () => {
    const app = fakeApp();
    const { cards, launcher } = app;
    const created = cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'general' }, tasks: BUILD.slice(0, 1) }, cards.context()),
    );
    const ready = cards.save(moveCardToReady(created, cards.context()));
    const running = cards.save(startCard(ready, launcher.plan(ready, nextTask(ready)), cards.context()));
    const done = { kind: 'succeeded', resultText: HANDOFF } as const;
    const card = cards.save(finishTask(running, done, cards.context(), { ...RULES, reportWritten: true }));

    const view = await approve(app).execute(new ApproveCardCommand(card.id));

    expect(view.column).toBe('done');
    expect(app.publisher.published).toEqual([]);
    expect(app.workspaces.removed).toEqual([]);
    expect(app.store.events.at(-1)).not.toHaveProperty('pullRequestUrl');
  });

  it('keeps the card in Needs review and records nothing when publishing fails', async () => {
    const app = fakeApp();
    app.publisher.fail = true;
    const card = cardInReview(app);
    const before = app.store.events.length;
    await expect(approve(app).execute(new ApproveCardCommand(card.id))).rejects.toThrow('push rejected');
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.store.events).toHaveLength(before);
  });

  it('still approves when the worktree cannot be removed', async () => {
    const app = fakeApp();
    app.workspaces.failRemove = true;
    const card = cardInReview(app);
    const view = await approve(app).execute(new ApproveCardCommand(card.id));
    expect(view.column).toBe('done');
  });

  it('refuses a card whose task failed, before publishing anything', async () => {
    const app = fakeApp();
    const card = cardInReview(app, 'no note');
    await expect(approve(app).execute(new ApproveCardCommand(card.id))).rejects.toThrow(DomainError);
    expect(app.publisher.published).toEqual([]);
  });
});

describe('approving plan edits', () => {
  it('applies them and launches the next task, publishing nothing', async () => {
    const app = fakeApp();
    const card = cardInReview(app, `${HANDOFF}\n## Plan edits\n- add builder after 1: Docs. Reason: x`, BUILD);
    const view = await approve(app).execute(new ApproveCardCommand(card.id));
    await settle();
    expect(view.column).toBe('running');
    expect(view.chain.map((s) => `${s.agent}:${s.status}`)).toEqual([
      'builder:done',
      'builder:running',
      'reviewer:pending',
    ]);
    expect(app.publisher.published).toEqual([]);
    expect(app.runner.started).toHaveLength(1);
    expect(app.workspaces.prepared.at(-1)).toMatchObject({ base: card.tasks[0]?.branch });
  });
});

describe('approving a chain', () => {
  it('removes the worktree of every task that ran', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    await approve(app).execute(new ApproveCardCommand(card.id));
    expect(app.workspaces.removed.map((w) => w.worktreePath)).toEqual(card.tasks.map((t) => t.worktreePath));
  });
});

describe('rejecting a chain', () => {
  it('resumes the last task that can change files and requeues the tasks after it', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    await reject(app).execute(new RejectCardCommand(card.id, 'Handle errors'));
    await settle();
    expect(app.store.get(card.id)?.tasks.map((t) => t.status)).toEqual(['running', 'pending']);
    expect(app.runner.started[0]?.spec).toMatchObject({ taskId: card.tasks[0]?.id, resume: true });
  });

  it('goes back to the last task when the agents cannot be read', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    app.agents.failList = true;
    await reject(app).execute(new RejectCardCommand(card.id, 'Again'));
    await settle();
    expect(app.runner.started[0]?.spec.taskId).toBe(card.tasks[1]?.id);
  });
});

describe(RejectCardHandler.name, () => {
  it('sends the card back to Running and continues the task’s session with the comment', async () => {
    const app = fakeApp();
    const card = cardInReview(app);

    const view = await reject(app).execute(new RejectCardCommand(card.id, 'Use other words'));

    expect(view.column).toBe('running');
    expect(app.store.events.slice(-2).map((e) => e.type)).toEqual(['card.rejected', 'task.reopened']);
    expect(app.runner.started[0]?.spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(app.runner.started[0]?.spec.prompt).toContain('Use other words');
    expect(app.store.lessons()).toEqual([]);
  });

  it('asks for a lesson for the agent the comment goes back to, saved with the rejection', async () => {
    const app = fakeApp();
    const card = chainInReview(app);

    await reject(app).execute(new RejectCardCommand(card.id, 'Run the tests first', true));

    expect(app.store.lessons()).toMatchObject([
      {
        cardId: card.id,
        taskId: card.tasks[0]?.id,
        agent: 'builder',
        comment: 'Run the tests first',
        status: 'drafting',
      },
    ]);
    expect(app.store.events.slice(-4).map((e) => e.type)).toEqual([
      'card.rejected',
      'task.reopened',
      'task.requeued',
      'lesson.requested',
    ]);
    await settle();
    expect(app.store.lessons()[0]?.status).toBe('proposed');
    expect(app.drafter.prompts[0]).toContain('Run the tests first');
  });

  it('refuses to run another session on a card over its cost limit', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const taskId = card.tasks[0]?.id ?? '';
    app.log.append({
      cardId: card.id,
      taskId,
      at: 'now',
      raw: '',
      summaries: [{ kind: 'result', text: 'x', costUsd: 6 }],
    });

    await expect(reject(app).execute(new RejectCardCommand(card.id, 'Again'))).rejects.toThrow(
      'has spent $6.00 of its $5.00 cost limit',
    );
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.runner.started).toHaveLength(0);
  });

  it('refuses an empty comment and starts nothing', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    await expect(reject(app).execute(new RejectCardCommand(card.id, ' '))).rejects.toThrow(DomainError);
    expect(app.runner.started).toEqual([]);
  });
});
