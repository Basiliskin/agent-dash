import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady } from '../domain/card.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { SchedulingSettings, TaskScheduler } from './task-scheduler.js';

/** A card moved to Ready but not started yet. */
function waiting(app: FakeApp, title: string): string {
  const { cards } = app;
  const card = cards.save(
    createCard(
      { title, goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks: [{ agent: 'builder', title: 'Build' }] },
      cards.context(),
    ),
  );
  return cards.save(moveCardToReady(card, cards.context())).id;
}

describe(TaskScheduler.name, () => {
  it('starts waiting cards up to the limit and leaves the rest in Ready', async () => {
    const app = fakeApp();
    const ids = ['A', 'B', 'C'].map((title) => waiting(app, title));

    app.scheduler.fill();
    await settle();

    expect(ids.map((id) => app.store.get(id)?.column)).toEqual(['running', 'running', 'ready']);
    expect(app.runner.started).toHaveLength(2);
    expect(app.scheduler.capacity()).toEqual({ running: 2, limit: 2, usageHold: 0.8, heldForUsage: false });
  });

  it('starts the next waiting card when a task settles', async () => {
    const app = fakeApp();
    const ids = ['A', 'B', 'C'].map((title) => waiting(app, title));
    app.scheduler.fill();
    await settle();

    app.runner.started[0]?.listener.onExit({ code: 1 });
    await settle();

    expect(app.store.get(ids[0] ?? '')?.column).toBe('needs_review');
    expect(app.store.get(ids[2] ?? '')?.column).toBe('running');
  });

  it('holds new starts while plan usage is too high', () => {
    const app = fakeApp();
    const id = waiting(app, 'A');
    app.log.usage = { fiveHourUtilization: 0.9, fiveHourResetsAt: '2099-01-01T00:00:00.000Z' };

    app.scheduler.fill();

    expect(app.store.get(id)?.column).toBe('ready');
    expect(app.scheduler.capacity()).toEqual({
      running: 0,
      limit: 2,
      fiveHourUtilization: 0.9,
      fiveHourResetsAt: '2099-01-01T00:00:00.000Z',
      usageHold: 0.8,
      heldForUsage: true,
    });
    expect(app.scheduler.queue()).toMatchObject([{ cardId: id, waitsFor: 'usage' }]);
  });

  it('shows weekly usage without holding new starts on it', () => {
    const app = fakeApp();
    app.log.usage = {
      fiveHourUtilization: 0.1,
      sevenDayUtilization: 0.95,
      sevenDayResetsAt: '2099-01-01T00:00:00.000Z',
    };

    expect(app.scheduler.capacity()).toMatchObject({
      fiveHourUtilization: 0.1,
      sevenDayUtilization: 0.95,
      sevenDayResetsAt: '2099-01-01T00:00:00.000Z',
      heldForUsage: false,
    });
  });

  it('takes its limits from the settings, and each project’s from the project', async () => {
    const app = fakeApp();
    const settings = new SchedulingSettings(3, 0.8, app.projectStore);
    expect(settings).toMatchObject({ maxRunning: 3, usageHold: 0.8 });
    const shop = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    await app.projects.create({ name: 'blog', description: '', folder: '/code/blog' });
    app.projects.setLimit(shop.id, 1);
    expect(settings.projects).toEqual(new Map([[shop.id, 1]]));
  });
});
