import { describe, expect, it } from 'vitest';
import { settle } from '../fakes.test.js';
import { BriefingMaker } from './briefing-maker.js';
import { fakeRoutines } from './routine-fakes.test.js';

const START = { briefingId: 'b1', title: 'Morning', startedAt: '2026-12-26T09:00:00.000Z' };

describe(BriefingMaker.name, () => {
  it('makes a briefing with the routine’s model and limit, and records nothing', async () => {
    const { maker, agent, store, routine } = fakeRoutines();
    const made = maker.make(routine, START);
    await settle();
    expect(agent.inputs).toMatchObject([{ briefingId: 'b1', model: 'haiku', costLimitUsd: 2, github: true }]);
    agent.finish();
    expect(await made).toMatchObject({ id: 'b1', routine: 'morning', status: 'complete', costUsd: 0.2 });
    expect(store.events).toEqual([]);
  });

  it('makes a Failed one when the session cannot run', async () => {
    const { maker, agent, routine } = fakeRoutines();
    const made = maker.make(routine, START);
    await settle();
    agent.reject();
    expect(await made).toMatchObject({ status: 'failed' });
  });
});
