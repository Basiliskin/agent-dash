import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady } from '../domain/card.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { SchedulingRules, SchedulingSettings, TaskScheduler } from './task-scheduler.js';

/** A card moved to Ready but not started yet, in the project when one is given. */
function waiting(app: FakeApp, title: string, projectId?: string): string {
  const { cards } = app;
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const work = { kind: 'repo', repoPath: '/repo' } as const;
  const card = cards.save(
    createCard({ title, goal: 'G', work, tasks, ...(projectId === undefined ? {} : { projectId }) }, cards.context()),
  );
  return cards.save(moveCardToReady(card, cards.context())).id;
}

/** A project that runs one card at a time. */
async function soloProject(app: FakeApp): Promise<string> {
  const project = await app.projects.create({ name: 'solo', description: '', folder: '/repo' });
  return app.projects.setOneAtATime(project.id, true).id;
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

  it('starts one card of a one-at-a-time project, giving the other slot to a card behind it', async () => {
    const app = fakeApp();
    const solo = await soloProject(app);
    const [first, second] = [waiting(app, 'A', solo), waiting(app, 'B', solo)];
    const loose = waiting(app, 'C');

    app.scheduler.fill();
    await settle();

    expect([first, second, loose].map((id) => app.store.get(id)?.column)).toEqual(['running', 'ready', 'running']);
    expect(app.scheduler.queue()).toMatchObject([{ cardId: second, waitsFor: 'project' }]);
  });

  it('takes its limits from the settings', () => {
    expect(new SchedulingSettings(3, 0.8)).toEqual({ maxRunning: 3, usageHold: 0.8 });
  });

  it('adds the projects that run one card at a time to the settings’ limits', async () => {
    const app = fakeApp();
    const solo = await soloProject(app);
    await app.projects.create({ name: 'free', description: '', folder: '/repo' });
    const rules = new SchedulingRules(new SchedulingSettings(3, 0.8), app.projectStore);
    expect(rules.limits()).toEqual({ maxRunning: 3, usageHold: 0.8, oneAtATime: new Set([solo]) });
  });
});
