import { describe, expect, it } from 'vitest';
import { autoApp, stopped } from './auto-fakes.test.js';
import { AutoState, PullRequestStatuses } from './auto-state.js';

describe(PullRequestStatuses.name, () => {
  it('keeps what GitHub last said while it is unsure or cannot answer, and forgets a pull request no longer open', async () => {
    const app = autoApp();
    const statuses = new PullRequestStatuses(app.publisher);
    const card = stopped(app);
    await app.replies.sendNow(card.id);
    const done = app.cards.load(card.id);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'conflicts' };
    await statuses.refresh([done]);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'unknown', checks: 'pending' };
    await statuses.refresh([done]);
    expect(statuses.of(card.id)).toEqual({ mergeable: 'conflicts', checks: 'pending' });
    app.publisher.status = () => Promise.reject(new Error('gh is down\nsecond line'));
    await statuses.refresh([done]);
    expect(statuses.of(card.id)?.mergeable).toBe('conflicts');
    expect(statuses.unreadWhy(card.id)).toBe('gh is down');
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- gh can fail with anything
    app.publisher.status = () => Promise.reject('no error object');
    await statuses.refresh([done]);
    expect(statuses.unreadWhy(card.id)).toBe('no error object');
    statuses.forget(card.id);
    expect(statuses.unreadWhy(card.id)).toBeUndefined();
    await statuses.refresh([done]);
    app.publisher.status = () =>
      Promise.resolve({ state: 'merged', mergeable: 'unknown', base: 'main', head: 'h', checks: 'passing' });
    await statuses.refresh([done]);
    expect(statuses.of(card.id)).toBeUndefined();
    expect(statuses.unreadWhy(card.id)).toBeUndefined();
  });

  it('says unknown, not clean, while GitHub works out a pull request that did not conflict', async () => {
    const app = autoApp();
    const statuses = new PullRequestStatuses(app.publisher);
    const card = stopped(app);
    await app.replies.sendNow(card.id);
    const done = app.cards.load(card.id);
    await statuses.refresh([done]);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'unknown' };
    await statuses.refresh([done]);
    expect(statuses.of(card.id)).toEqual({ mergeable: 'unknown', checks: 'passing' });
    statuses.forget(card.id);
    expect(statuses.of(card.id)).toBeUndefined();
  });
});

describe(AutoState.name, () => {
  it('asks GitHub about a card’s pull request only while it is open', async () => {
    const app = autoApp();
    const card = stopped(app);
    let asked = 0;
    const status = app.publisher.status.bind(app.publisher);
    app.publisher.status = (...args) => {
      asked += 1;
      return status(...args);
    };
    await app.state.refreshPullRequest(card.id);
    expect(asked).toBe(0);
    await app.replies.sendNow(card.id);
    await app.state.refreshPullRequest(card.id);
    expect(asked).toBe(1);
  });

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
