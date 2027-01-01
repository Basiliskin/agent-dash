import { describe, expect, it } from 'vitest';
import { settle } from '../fakes.test.js';
import { ReadAllBriefingsHandler } from './briefing-commands.js';
import { fakeRoutines } from './routine-fakes.test.js';
import { GetBriefingHandler, GetBriefingQuery, GetRoutinesHandler, GetRoutinesQuery } from './routine-queries.js';

describe('routine queries', () => {
  it('lists each routine with its settings, next run and briefings, a bad file, and one whose file is gone', async () => {
    const app = fakeRoutines();
    const handler = new GetRoutinesHandler(app.catalog, app.records);
    expect(new GetRoutinesQuery()).toBeDefined();
    await app.runner.run();
    expect((await handler.execute())[0]).toMatchObject({ name: 'morning', makingSince: app.clock.at, briefings: [] });
    await settle();
    app.agent.finish();
    await settle();

    const { title, cron, instructions, model, costLimitUsd } = app.routine;
    const settings = { title, cron, instructions, model, costLimitUsd };
    app.catalog.files.push(
      { name: 'bad', problem: 'it is not JSON' },
      { name: 'never', routine: { ...app.routine, name: 'never', cron: '0 9 31 2 *' } },
    );
    const summary = { id: 'id-1', status: 'complete', summary: '1 new. Fine', needsYou: 1, costUsd: 0.2 };
    const times = { dueAt: app.clock.at, madeAt: app.clock.at };
    const nextRun = new Date(Date.parse(app.clock.at) + 86_400_000).toISOString();
    expect(await handler.execute()).toEqual([
      { name: 'bad', problem: 'it is not JSON', monthSpendUsd: 0, briefings: [] },
      { name: 'morning', settings, nextRun, monthSpendUsd: 0.2, briefings: [{ ...summary, ...times }] },
      { name: 'never', settings: { ...settings, cron: '0 9 31 2 *' }, monthSpendUsd: 0, briefings: [] },
    ]);

    app.catalog.files = [];
    await new ReadAllBriefingsHandler(app.records).execute();
    expect(await handler.execute()).toMatchObject([
      {
        problem: 'There is no routines/morning.json now',
        gone: true,
        monthSpendUsd: 0.2,
        briefings: [{ readAt: app.clock.at }],
      },
    ]);
  });

  it('adds up only what this month’s briefings cost', async () => {
    const app = fakeRoutines();
    const handler = new GetRoutinesHandler(app.catalog, app.records);
    const makeAt = async (at: Date) => {
      app.clock.at = at.toISOString();
      await app.runner.runNow('morning');
      await settle();
      app.agent.finish();
      await settle();
      return (await handler.execute())[0]?.monthSpendUsd;
    };
    expect(await makeAt(new Date(2026, 10, 30, 23, 59))).toBe(0.2);
    expect(await makeAt(new Date(2026, 11, 1))).toBe(0.2);
    expect(await makeAt(new Date(2026, 11, 2))).toBe(0.4);
  });

  it('leaves out what a Failed briefing of Run now does not have', async () => {
    const app = fakeRoutines();
    app.login.state = { state: 'not_connected', why: '' };
    await app.runner.runNow('morning');
    await settle();
    const [view] = await new GetRoutinesHandler(app.catalog, app.records).execute();
    expect(Object.keys(view?.briefings[0] ?? {}).sort()).toEqual(['id', 'madeAt', 'needsYou', 'status', 'summary']);
  });

  it('gives one briefing whole', async () => {
    const app = fakeRoutines();
    await app.runner.run();
    await settle();
    app.agent.finish();
    await settle();
    const handler = new GetBriefingHandler(app.records);
    expect((await handler.execute(new GetBriefingQuery('id-1'))).needsYou).toHaveLength(1);
    await expect(handler.execute(new GetBriefingQuery('b9'))).rejects.toThrow('There is no briefing b9');
  });
});
