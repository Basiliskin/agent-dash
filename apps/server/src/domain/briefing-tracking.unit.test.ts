import { describe, expect, it } from 'vitest';
import type { Briefing, BriefingItem, BriefingSource } from '@agent-board/events';
import { countChanges, lastSuccessful, trackItems, waitingItems, type BriefingGroups } from './briefing-tracking.js';

// Local times, so the tests read the same in every time zone.
const at = (day: number, hour = 9, minute = 0): string => new Date(2026, 10, day, hour, minute).toISOString();
const pull = (n: number, title = `Pull ${String(n)}`): BriefingItem => {
  const key = `https://github.com/o/r/pull/${String(n)}`;
  return { key, title, link: key };
};
const issue: BriefingItem = { key: 'SHOP-1', title: 'Cart', link: 'https://acme.atlassian.net/browse/SHOP-1' };
const none: BriefingGroups = { needsYou: [], fyi: [], allClear: [] };
const all = new Set<BriefingSource>(['github', 'jira']);

function made(groups: Partial<Briefing>, madeAt = at(16)): Briefing {
  return {
    ...{ id: 'b1', routine: 'morning', title: 'Morning', instructions: 'Reviews', status: 'complete' },
    ...{ startedAt: madeAt, madeAt, summary: 'Fine', ...none, actions: [], notConnected: [], problems: [] },
    ...groups,
  };
}

function track(groups: Partial<BriefingGroups>, previous?: Briefing, madeAt = at(17), fullyRead = all) {
  return trackItems({ ...none, ...groups }, previous, { fullyRead, madeAt });
}

describe('lastSuccessful', () => {
  const routine = { name: 'morning', instructions: 'Reviews' };
  const good = made({ id: 'good', status: 'partial' });

  it('is the routine’s newest that did not fail', () => {
    const newestFirst = [made({ id: 'x', status: 'failed' }), made({ id: 'y', routine: 'other' }), good, made({})];
    expect(lastSuccessful(newestFirst, routine)).toBe(good);
    expect(lastSuccessful([], routine)).toBeUndefined();
  });

  it('is none after the instructions change', () => {
    expect(lastSuccessful([good], { ...routine, instructions: 'Other' })).toBeUndefined();
  });
});

describe('trackItems', () => {
  it('tags everything New without a previous briefing', () => {
    const now = track({ needsYou: [pull(1)], fyi: [issue], allClear: [pull(2)] });
    const isNew = { since: at(17), change: { kind: 'new' } };
    expect(now).toEqual({
      needsYou: [{ ...pull(1), ...isNew }],
      fyi: [{ ...issue, ...isNew }],
      allClear: [{ ...pull(2), ...isNew }],
    });
  });

  it('matches by key whatever the wording or group, and counts days since it was first told', () => {
    const first = made(track({ needsYou: [pull(1)] }, undefined, at(16, 9, 1)), at(16, 9, 1));
    const second = made(track({ fyi: [pull(1, 'Reworded')] }, first), at(17));
    expect(second.fyi).toEqual([
      { ...pull(1, 'Reworded'), since: at(16, 9, 1), change: { kind: 'still_open', days: 1 } },
    ]);
    const shouted = { ...pull(1), key: 'https://github.com/O/R/pull/1' };
    expect(track({ needsYou: [shouted] }, second, at(19, 8)).needsYou[0]?.change).toEqual({
      kind: 'still_open',
      days: 3,
    });
  });

  it('takes an item from before tracking to be as old as its briefing', () => {
    expect(track({ fyi: [issue] }, made({ fyi: [issue] })).fyi[0]).toMatchObject({ since: at(16) });
  });

  it('resolves what was waiting and is now all clear or gone, once', () => {
    const previous = made({ needsYou: [{ ...pull(1), note: 'Waits on you' }], fyi: [issue], allClear: [pull(3)] });
    const now = track({ allClear: [{ ...issue, note: 'Done' }] }, previous);
    const resolved = { since: at(16), change: { kind: 'resolved' } };
    expect(now.allClear).toEqual([
      { ...issue, note: 'Done', ...resolved },
      { ...pull(1), note: 'No longer among what this routine watches.', ...resolved },
    ]);
    expect(track({ allClear: [issue] }, made(now)).allClear).toEqual([issue]);
  });

  it('tags an item New when it was all clear and waits again', () => {
    expect(track({ needsYou: [issue] }, made({ allClear: [issue] })).needsYou[0]?.change).toEqual({ kind: 'new' });
  });

  it('keeps what it could not check, with its age, until its source is read again', () => {
    const noted = { ...issue, note: 'Waits on you' };
    const previous = made(track({ needsYou: [noted], fyi: [pull(1), pull(2)] }, undefined, at(16)));
    const now = track({}, previous, at(17), new Set<BriefingSource>(['github']));
    expect(now.notChecked).toEqual([{ ...noted, since: at(16) }]);
    expect(now.allClear.map((i) => i.key)).toEqual([pull(1).key, pull(2).key]);
    const partial = made(now, at(17));
    expect(waitingItems(partial)).toEqual(now.notChecked);
    expect(track({ needsYou: [issue] }, partial, at(18)).needsYou[0]?.change).toEqual({ kind: 'still_open', days: 2 });
  });

  it('keeps an item given twice in its more pressing group', () => {
    const now = track({ needsYou: [issue], fyi: [issue], allClear: [issue] });
    expect(now).toMatchObject({ needsYou: [{ key: 'SHOP-1' }], fyi: [], allClear: [] });
  });
});

describe('countChanges', () => {
  it('counts each kind of change, leaving out those there are none of', () => {
    const previous = made({ needsYou: [pull(1), pull(2)], fyi: [issue] });
    const now = track({ needsYou: [pull(1), pull(4)], fyi: [pull(5)] }, previous, at(17), new Set(['github']));
    expect(countChanges(now)).toBe('2 new, 1 resolved, 1 still waiting, 1 not checked');
    expect(countChanges(none)).toBe('');
    expect(countChanges({ ...none, allClear: [issue] })).toBe('');
  });
});
