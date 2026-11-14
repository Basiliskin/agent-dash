import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { GetSchedulesHandler, GetSchedulesQuery } from './schedule-queries.js';

const card = { title: 'Check deps', goal: 'List outdated packages', work: { kind: 'repo', repoPath: '/r' } } as const;

describe(GetSchedulesHandler.name, () => {
  it('answers a query with no parameters', () => {
    expect(new GetSchedulesQuery()).toBeInstanceOf(GetSchedulesQuery);
  });

  it('lists each schedule with its next run, newest card and anything stopping it', async () => {
    const app = fakeApp();
    const now = new Date(app.clock.at);
    const atClock = `${String(now.getMinutes())} ${String(now.getHours())} * * *`;
    app.schedules.files = [
      { name: 'broken', problem: 'schedules/broken.json: needs "cron"' },
      { name: 'daily', schedule: { name: 'daily', cron: atClock, card: { ...card, template: 'build' } } },
      { name: 'never', schedule: { name: 'never', cron: '0 0 31 2 *', card } },
      { name: 'nobody', schedule: { name: 'nobody', cron: atClock, card: { ...card, agent: 'nobody' } } },
      { name: 'typo', schedule: { name: 'typo', cron: 'every day', card } },
    ];
    await app.scheduleRunner.run();
    const made = app.store.list()[0];

    const views = await new GetSchedulesHandler(app.schedules, app.cards, app.scheduleRunner).execute();

    expect(views).toEqual([
      { name: 'broken', cron: '', title: '', work: 'repo', problem: 'schedules/broken.json: needs "cron"' },
      {
        name: 'daily',
        cron: atClock,
        title: 'Check deps',
        work: 'repo',
        template: 'build',
        lastCardId: made?.id,
        nextRunAt: new Date(Date.parse(app.clock.at) + 86_400_000).toISOString(),
      },
      { name: 'never', cron: '0 0 31 2 *', title: 'Check deps', work: 'repo' },
      {
        name: 'nobody',
        cron: atClock,
        title: 'Check deps',
        work: 'repo',
        agent: 'nobody',
        nextRunAt: new Date(Date.parse(app.clock.at) + 86_400_000).toISOString(),
        problem: 'There is no agent named nobody',
      },
      {
        name: 'typo',
        cron: 'every day',
        title: 'Check deps',
        work: 'repo',
        problem: '"every day" needs five fields: minute hour day month weekday',
      },
    ]);
  });
});
