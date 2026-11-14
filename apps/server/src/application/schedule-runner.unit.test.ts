import { describe, expect, it } from 'vitest';
import { fakeApp, settle } from './fakes.test.js';
import type { Schedule } from './ports.js';
import { ScheduleRunner } from './schedule-runner.js';

/** A schedule due at the fake clock's minute, every day, in whatever time zone the tests run in. */
function dailyAtClock(app: ReturnType<typeof fakeApp>, card: Partial<Schedule['card']> = {}): Schedule {
  const now = new Date(app.clock.at);
  return {
    name: 'daily',
    cron: `${String(now.getMinutes())} ${String(now.getHours())} * * *`,
    card: {
      title: 'Check deps',
      goal: 'List outdated packages',
      work: { kind: 'general' },
      agent: 'investigator',
      ...card,
    },
  };
}

const DAY_MS = 86_400_000;

describe(ScheduleRunner.name, () => {
  it('makes the card in the project the schedule names, and records an unknown or archived one as its failure', async () => {
    const app = fakeApp();
    const shop = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    app.schedules.files = [
      { name: 'daily', schedule: dailyAtClock(app, { project: 'SHOP', work: { kind: 'repo', repoPath: '/r' } }) },
    ];
    await app.scheduleRunner.run();
    expect(app.store.list()[0]).toMatchObject({ projectId: shop.id, work: { kind: 'repo', repoPath: '/code/shop' } });

    const other = fakeApp();
    other.schedules.files = [{ name: 'daily', schedule: dailyAtClock(other, { project: 'gone' }) }];
    await other.scheduleRunner.run();
    expect(other.scheduleRunner.failure('daily')).toBe('No project named gone');
    expect(other.store.list()).toEqual([]);
  });

  it('makes a due schedule’s card straight in Ready, in one save, and starts it', async () => {
    const app = fakeApp();
    app.schedules.files = [
      { name: 'broken', problem: 'unreadable' },
      { name: 'daily', schedule: dailyAtClock(app) },
    ];

    await app.scheduleRunner.run();
    await settle();

    const [card] = app.store.list();
    expect(card).toMatchObject({ title: 'Check deps', schedule: { name: 'daily', dueAt: app.clock.at } });
    expect(app.folders.created[0]).toBe(card?.id);
    expect(app.store.events.slice(0, 2)).toMatchObject([
      { type: 'card.created', actor: { kind: 'server' }, scheduledRun: { schedule: 'daily', dueAt: app.clock.at } },
      { type: 'card.moved_to_ready', actor: { kind: 'server' } },
    ]);
    expect(app.store.events.map((e) => e.type)).toContain('card.started');
    expect(app.feed.published.filter((i) => i.item.type === 'card_changed').length).toBeGreaterThan(0);
  });

  it('makes one card per due run, even when two ticks overlap, and skips the next run while it is open', async () => {
    const app = fakeApp();
    app.schedules.files = [{ name: 'daily', schedule: dailyAtClock(app) }];

    await Promise.all([app.scheduleRunner.run(), app.scheduleRunner.run()]);
    await app.scheduleRunner.run();
    expect(app.store.list()).toHaveLength(1);

    app.clock.at = new Date(Date.parse(app.clock.at) + DAY_MS).toISOString();
    await app.scheduleRunner.run();
    expect(app.store.list()).toHaveLength(1);
    expect(app.store.events.at(-1)).toMatchObject({ type: 'card.schedule_skipped', schedule: 'daily' });
  });

  it('remembers why a run failed until a run succeeds', async () => {
    const app = fakeApp();
    app.schedules.files = [{ name: 'daily', schedule: dailyAtClock(app, { agent: 'nobody' }) }];
    await app.scheduleRunner.run();
    expect(app.scheduleRunner.failure('daily')).toBe('There is no agent named nobody');
    expect(app.store.list()).toEqual([]);

    app.schedules.files = [{ name: 'daily', schedule: dailyAtClock(app) }];
    await app.scheduleRunner.run();
    expect(app.scheduleRunner.failure('daily')).toBeUndefined();
    expect(app.store.list()).toHaveLength(1);
  });
});
