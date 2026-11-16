import { describe, expect, it } from 'vitest';
import { autoApp, stopped } from './auto-fakes.test.js';
import { AutoState, PullRequestConflicts } from './auto-state.js';

describe(PullRequestConflicts.name, () => {
  it('keeps what GitHub last said while it is unsure or cannot answer, and forgets conflicts once they are gone', async () => {
    const app = autoApp();
    const conflicts = new PullRequestConflicts(app.publisher);
    const card = stopped(app);
    await app.replies.sendNow(card.id);
    const done = app.cards.load(card.id);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'conflicts' };
    await conflicts.refresh([done]);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'unknown' };
    await conflicts.refresh([done]);
    expect(conflicts.has(card.id)).toBe(true);
    app.publisher.status = () => Promise.reject(new Error('gh is down'));
    await conflicts.refresh([done]);
    expect(conflicts.has(card.id)).toBe(true);
    app.publisher.status = () => Promise.resolve({ state: 'merged', mergeable: 'unknown', base: 'main', head: 'h' });
    await conflicts.refresh([done]);
    expect(conflicts.has(card.id)).toBe(false);
  });
});

describe(AutoState.name, () => {
  it('reads the switch in Settings, saves a change with its event, and lets a card’s own switch win', () => {
    const app = autoApp();
    const card = stopped(app);
    expect(app.state.setting()).toBe(true);
    app.state.saveSetting(false);
    expect(app.state.setting()).toBe(false);
    expect(app.setting.events).toEqual([expect.objectContaining({ from: true, to: false })]);
    expect(app.state.on(card)).toBe(false);
    expect(app.state.on({ ...card, auto: true })).toBe(true);
    expect(app.state.decide(card)).toMatchObject({ kind: 'hold', why: 'Auto is off for this card' });
  });
});
