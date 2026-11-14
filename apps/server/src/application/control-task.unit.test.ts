import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady } from '../domain/card.js';
import { DomainError } from '../domain/card.js';
import {
  KillTaskCommand,
  KillTaskHandler,
  PauseTaskCommand,
  PauseTaskHandler,
  ResumeTaskCommand,
  ResumeTaskHandler,
} from './control-task.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';

/** Moves new cards to Ready and lets the scheduler start them; returns their ids. */
async function started(app: FakeApp, ...titles: string[]): Promise<string[]> {
  const ids = titles.map((title) => {
    const tasks = [{ agent: 'builder', title: 'Build' }];
    const card = app.cards.save(
      createCard({ title, goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
    );
    return app.cards.save(moveCardToReady(card, app.cards.context())).id;
  });
  app.scheduler.fill();
  await settle();
  return ids;
}

function handlers(app: FakeApp) {
  return {
    pause: new PauseTaskHandler(app.cards, app.store, app.runner, app.scheduler),
    resume: new ResumeTaskHandler(app.cards, app.scheduler),
    kill: new KillTaskHandler(app.cards, app.runner, app.scheduler),
  };
}

const statusOf = (app: FakeApp, id: string) => app.store.get(id)?.tasks[0]?.status;

describe(PauseTaskHandler.name, () => {
  it('stops the session, records how long it ran, and gives the slot to a waiting card', async () => {
    const app = fakeApp();
    const [a = '', , c = ''] = await started(app, 'A', 'B', 'C');
    app.clock.at = '2026-11-13T10:02:00.000Z';

    const summary = await handlers(app).pause.execute(new PauseTaskCommand(a));
    await settle();

    expect(summary.chain).toMatchObject([{ status: 'paused' }]);
    expect(app.runner.stopped).toEqual([app.store.get(a)?.tasks[0]?.id]);
    expect(app.store.get(a)?.tasks[0]?.ranMs).toBe(120_000);
    expect(app.store.get(c)?.column).toBe('running');
  });

  it('refuses a card without a running task, leaving every session alone', async () => {
    const app = fakeApp();
    const [a = ''] = await started(app, 'A');
    const { pause } = handlers(app);
    await pause.execute(new PauseTaskCommand(a));
    await expect(pause.execute(new PauseTaskCommand(a))).rejects.toThrow(DomainError);
    expect(app.runner.stopped).toHaveLength(1);
  });

  it('pauses a task whose worktree is still being set up, so its session never starts', async () => {
    const app = fakeApp();
    const tasks = [{ agent: 'builder', title: 'Build' }];
    const card = app.cards.save(
      createCard({ title: 'A', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
    );
    app.cards.save(moveCardToReady(card, app.cards.context()));
    app.scheduler.fill();
    await handlers(app).pause.execute(new PauseTaskCommand(card.id));
    await settle();
    expect(app.runner.started).toHaveLength(0);
    expect(statusOf(app, card.id)).toBe('paused');
  });
});

describe(ResumeTaskHandler.name, () => {
  it('resumes a paused task at once when a slot is free, with the time it has left', async () => {
    const app = fakeApp();
    const [a = ''] = await started(app, 'A');
    const { pause, resume } = handlers(app);
    app.clock.at = '2026-11-13T10:01:00.000Z';
    await pause.execute(new PauseTaskCommand(a));

    const summary = await resume.execute(new ResumeTaskCommand(a));
    await settle();

    expect(summary.chain).toMatchObject([{ status: 'running' }]);
    expect(app.runner.started.at(-1)?.spec).toMatchObject({ resume: true, usedMs: 60_000 });
  });

  it('waits for a slot, then resumes ahead of cards in Ready', async () => {
    const app = fakeApp();
    const [a = '', b = '', c = ''] = await started(app, 'A', 'B', 'C');
    const { pause, resume } = handlers(app);
    await pause.execute(new PauseTaskCommand(a));
    await settle();
    expect(app.store.get(c)?.column).toBe('running');

    expect((await resume.execute(new ResumeTaskCommand(a))).chain).toMatchObject([{ status: 'paused' }]);
    app.runner.started.find((s) => s.spec.cardId === b)?.listener.onExit({ code: 1 });
    await settle();

    expect(statusOf(app, a)).toBe('running');
  });
});

describe(KillTaskHandler.name, () => {
  it('stops a running task for good and sends the card to review', async () => {
    const app = fakeApp();
    const [a = ''] = await started(app, 'A');
    const summary = await handlers(app).kill.execute(new KillTaskCommand(a));
    expect(summary.column).toBe('needs_review');
    expect(app.store.get(a)?.tasks[0]?.failure).toEqual({ kind: 'stopped_by_user' });
    expect(app.runner.stopped).toHaveLength(1);
  });

  it('kills a paused task, and refuses a card with nothing to kill', async () => {
    const app = fakeApp();
    const [a = ''] = await started(app, 'A');
    const { pause, kill } = handlers(app);
    await pause.execute(new PauseTaskCommand(a));
    expect((await kill.execute(new KillTaskCommand(a))).column).toBe('needs_review');
    await expect(kill.execute(new KillTaskCommand(a))).rejects.toThrow('no task is active');
  });
});
