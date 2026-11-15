import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { GetSchedulesHandler, GetSchedulesQuery } from './schedule-queries.js';

const card = {
  title: 'Check deps',
  goal: 'List outdated packages',
  work: { kind: 'repo', repoPath: '/r' },
} as const;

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

    const week = Array.from({ length: 7 }, (_, i) =>
      new Date(Date.parse(app.clock.at) + (i + 1) * 86_400_000).toISOString(),
    );
    const cards = [{ cardId: made?.id, title: 'Check deps', at: app.clock.at, column: made?.column, failed: false }];
    const views = await new GetSchedulesHandler(app.schedules, app.cards, app.scheduleRunner, app.newCards).execute();

    expect(views).toEqual([
      {
        name: 'broken',
        cron: '',
        title: '',
        goal: '',
        work: 'repo',
        nextRuns: [],
        cards: [],
        problem: 'schedules/broken.json: needs "cron"',
      },
      {
        name: 'daily',
        cron: atClock,
        title: 'Check deps',
        goal: 'List outdated packages',
        work: 'repo',
        template: 'build',
        nextRuns: week,
        cards,
      },
      {
        name: 'never',
        cron: '0 0 31 2 *',
        title: 'Check deps',
        goal: 'List outdated packages',
        work: 'repo',
        nextRuns: [],
        cards: [],
      },
      {
        name: 'nobody',
        cron: atClock,
        title: 'Check deps',
        goal: 'List outdated packages',
        work: 'repo',
        agent: 'nobody',
        nextRuns: week,
        cards: [],
        problem: 'There is no agent named nobody',
      },
      {
        name: 'typo',
        cron: 'every day',
        title: 'Check deps',
        goal: 'List outdated packages',
        work: 'repo',
        nextRuns: [],
        cards: [],
        problem: '"every day" needs five fields: minute hour day month weekday',
      },
    ]);
  });

  it('names the schedule’s project, and says when it is missing or archived', async () => {
    const app = fakeApp();
    const old = await app.projects.create({ name: 'old', description: '', folder: '/code/old' });
    app.projects.archive(old.id, true);
    app.schedules.files = [
      { name: 'gone', schedule: { name: 'gone', cron: '0 9 * * *', card: { ...card, project: 'gone' } } },
      { name: 'old', schedule: { name: 'old', cron: '0 9 * * *', card: { ...card, project: 'old' } } },
    ];
    const views = await new GetSchedulesHandler(app.schedules, app.cards, app.scheduleRunner, app.newCards).execute();
    expect(views.map((v) => [v.project, v.problem])).toEqual([
      ['gone', 'No project named gone'],
      ['old', 'Project old is archived'],
    ]);
  });

  it('lists only the next run when none comes within the week', async () => {
    const app = fakeApp();
    const now = new Date(app.clock.at);
    const later = new Date(now.getTime() + 10 * 86_400_000);
    const cron = `0 0 ${String(later.getDate())} ${String(later.getMonth() + 1)} *`;
    app.schedules.files = [{ name: 'later', schedule: { name: 'later', cron, card } }];
    const [view] = await new GetSchedulesHandler(app.schedules, app.cards, app.scheduleRunner, app.newCards).execute();
    expect(view?.nextRuns).toHaveLength(1);
  });
});
