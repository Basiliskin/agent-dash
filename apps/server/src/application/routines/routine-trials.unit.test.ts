import { describe, expect, it } from 'vitest';
import { settle } from '../fakes.test.js';
import { fakeRoutines } from './routine-fakes.test.js';
import { GetRoutineTrialHandler, GetRoutineTrialQuery, RoutineTrials, TrialNotFoundError } from './routine-trials.js';
import { TryRoutineCommand, TryRoutineHandler } from './routine-writer-commands.js';

const FIELDS = { title: 'Evening', cron: '0 18 * * *', instructions: 'Reviews' };

describe(RoutineTrials.name, () => {
  const start = () => {
    const app = fakeRoutines();
    const trials = new RoutineTrials(app.maker, app.records);
    const handler = new TryRoutineHandler(trials);
    const view = new GetRoutineTrialHandler(trials);
    return {
      app,
      begin: (fields: object = FIELDS, name = 'evening') => handler.execute(new TryRoutineCommand(name, { ...fields })),
      view: (id: string) => view.execute(new GetRoutineTrialQuery(id)),
    };
  };

  it('is made as a routine’s is, with the draft’s model and limit, and recorded as an event alone', async () => {
    const { app, begin, view } = start();
    const { id } = await begin({ ...FIELDS, model: 'haiku', costLimitUsd: 0.5 });
    await settle();
    expect(await view(id)).toEqual({ id });
    expect(app.agent.inputs).toMatchObject([{ briefingId: id, model: 'haiku', costLimitUsd: 0.5, github: true }]);
    app.agent.finish();
    await settle();
    expect((await view(id)).briefing).toMatchObject({ id, routine: 'evening', title: 'Evening', status: 'complete' });
    expect(app.store.events).toMatchObject([
      { type: 'routine.trial_made', routine: 'evening', briefing: { id, costUsd: 0.2 } },
    ]);
    expect(app.store.briefings()).toEqual([]);
    expect(app.catalog.files.map((f) => f.name)).toEqual(['morning']);
  });

  it('is compared with the routine’s last briefing as a real one is, and never compared with itself', async () => {
    const { app, begin, view } = start();
    const tryIt = async (name: string, instructions: string) => {
      const { id } = await begin({ ...FIELDS, instructions }, name);
      await settle();
      app.agent.finish();
      await settle();
      return (await view(id)).briefing;
    };
    await app.runner.runNow('morning');
    await settle();
    app.agent.finish();
    await settle();

    const same = await tryIt('morning', app.routine.instructions);
    expect(same).toMatchObject({ summary: '1 still waiting. Fine', instructions: app.routine.instructions });
    expect(app.agent.inputs[1]?.prompt).toContain('## Still waiting in the last briefing');
    expect(await tryIt('morning', 'Other')).toMatchObject({ summary: '1 new. Fine' });
    await tryIt('evening', 'Reviews');
    expect(await tryIt('evening', 'Reviews')).toMatchObject({ summary: '1 new. Fine' });
  });

  it('says a trial is lost when it is unknown or could not be recorded, and holds only the newest', async () => {
    const { app, begin, view } = start();
    await expect(view('none')).rejects.toThrow(TrialNotFoundError);
    const { id } = await begin();
    await settle();
    app.store.failNext = true;
    app.agent.finish();
    await settle();
    await expect(view(id)).rejects.toThrow('was lost');

    const first = await begin();
    for (let i = 0; i < 20; i += 1) await begin();
    await expect(view(first.id)).rejects.toThrow(TrialNotFoundError);
    await settle();
    app.agent.finish();
    await settle();
    await expect(view(first.id)).rejects.toThrow(TrialNotFoundError);
  });
});
