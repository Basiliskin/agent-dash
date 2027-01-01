import { describe, expect, it } from 'vitest';
import { fakeRoutines } from './routine-fakes.test.js';
import { RoutineRecords } from './routine-records.js';

describe(RoutineRecords.name, () => {
  it('dates changes by the clock, gives each a new id, and finds where a routine stands', () => {
    const { records, store, clock } = fakeRoutines();
    const ctx = records.context();
    expect(ctx.at).toBe(clock.at);
    expect(ctx.nextId()).not.toBe(ctx.nextId());
    const run = { routine: 'morning', handledAt: 'T1' };
    store.state.set('morning', run);
    expect(records.runOf('morning')).toEqual(run);
    expect(records.runOf('evening')).toBeUndefined();
  });
});
