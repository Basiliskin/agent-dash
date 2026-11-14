import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { interruptTask, resumeTask } from '../domain/recovery.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { TaskRecovery } from './task-recovery.js';

function running(app: FakeApp): Card {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/repo' },
        tasks: [{ agent: 'builder', title: 'Build' }],
      },
      cards.context(),
    ),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  return cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
}

function recover(app: FakeApp): void {
  new TaskRecovery(app.cards, app.launcher, app.scheduler).onApplicationBootstrap();
}

describe(TaskRecovery.name, () => {
  it('resumes each task that was running when the server stopped, once, in its own session', async () => {
    const app = fakeApp();
    const card = running(app);
    const backlog = app.cards.save(
      createCard(
        {
          title: 'B',
          goal: 'G',
          work: { kind: 'repo', repoPath: '/r' },
          tasks: [{ agent: 'builder', title: 'Build' }],
        },
        app.cards.context(),
      ),
    );

    recover(app);
    await settle();

    expect(app.store.events.slice(-2).map((e) => e.type)).toEqual(['task.interrupted', 'task.resumed']);
    expect(app.store.get(card.id)?.tasks[0]).toMatchObject({ status: 'running', resumed: true });
    expect(app.store.get(backlog.id)?.column).toBe('backlog');
    expect(app.runner.started).toHaveLength(1);
    expect(app.runner.started[0]?.spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(app.runner.started[0]?.spec.prompt).toMatch(/^You were interrupted/);
  });

  it('fails a task that was already resumed once, and sends its card to review', () => {
    const app = fakeApp();
    const card = running(app);
    const interrupted = app.cards.save(interruptTask(card, app.cards.context()));
    app.cards.save(resumeTask(interrupted, app.cards.context()));

    recover(app);

    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.runner.started).toEqual([]);
  });
});
