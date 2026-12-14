import { describe, expect, it } from 'vitest';
import { AUTO_WAIT_MS } from '../../domain/auto.js';
import { autoApp, events, idle, stopped } from './auto-fakes.test.js';
import { ApproveCardCommand, ApproveCardHandler, WorkKeeping } from '../review-card.js';
import { AutoReplies, PULL_REQUEST_CHECK_MS } from './auto-replies.js';
import type { AutoSender } from './auto-sender.js';
import { SAVED } from './auto-fakes.test.js';

describe(AutoReplies.name, () => {
  it('waits five seconds with the reply on view, then approves a finished card as Auto', async () => {
    const app = autoApp();
    const card = stopped(app);
    const view = app.replies.view().cards[card.id];
    expect(view).toEqual({
      on: true,
      pending: { reply: 'Approve', dueAt: new Date(Date.parse(app.clock.at) + AUTO_WAIT_MS).toISOString() },
    });
    expect(app.publisher.published).toEqual([]);

    await app.timers.pass(AUTO_WAIT_MS);

    expect(app.store.get(card.id)?.column).toBe('done');
    expect(events(app, 'card.approved')).toEqual([expect.objectContaining({ auto: true })]);
    expect(app.replies.view().cards[card.id]).toEqual({ on: true });
  });

  it('records a reply the server refused, and leaves that stop to the user', async () => {
    const app = autoApp();
    const card = stopped(app);
    app.publisher.fail = true;
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(events(app, 'card.auto_failed')).toEqual([
      expect.objectContaining({ actor: { kind: 'server' }, reply: 'Approve', message: expect.any(String) as unknown }),
    ]);
    expect(app.replies.view().cards[card.id]?.held).toMatch(/^Auto’s reply failed: /);
  });

  it('drops the reply when the user decided first, and never sends one planned for an earlier stop', async () => {
    const app = autoApp();
    const card = stopped(app);
    const [planned] = app.timers.live(AUTO_WAIT_MS);
    const keeping = new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup);
    await new ApproveCardHandler(app.cards, keeping, app.policy, app.scheduler).execute(
      new ApproveCardCommand(card.id),
    );
    expect(app.timers.live(AUTO_WAIT_MS)).toEqual([]);
    planned?.run();
    await idle();
    expect(events(app, 'card.approved')).toEqual([expect.not.objectContaining({ auto: true })]);
  });

  it('works the card out again when its stop changed under a waiting reply', async () => {
    const app = autoApp();
    const card = stopped(app);
    app.setting.save({ ...SAVED, to: false });
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.published).toEqual([]);
    expect(app.replies.view().cards[card.id]).toEqual({ on: false, held: 'Auto is off for this card' });
  });

  it('records a failure that is not an Error in words', async () => {
    const app = autoApp();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a command can fail with anything
    const sender = { send: () => Promise.reject('gh exploded') } as unknown as AutoSender;
    const replies = new AutoReplies(app.cards, app.state, sender, app.timers);
    const card = stopped(app);
    await replies.sendNow(card.id);
    expect(events(app, 'card.auto_failed')).toEqual([expect.objectContaining({ message: 'gh exploded' })]);
  });

  it('stops every wait when the server shuts down', async () => {
    const app = autoApp();
    stopped(app);
    app.replies.onApplicationBootstrap();
    await idle();
    expect(app.timers.live(PULL_REQUEST_CHECK_MS)).toHaveLength(1);
    app.replies.onApplicationShutdown();
    app.replies.onApplicationShutdown();
    expect(app.timers.waits.every((w) => w.cancelled)).toBe(true);
  });

  it('asks GitHub no more once the server stopped during a check', async () => {
    const app = autoApp();
    app.replies.onApplicationBootstrap();
    app.replies.onApplicationShutdown();
    await idle();
    expect(app.timers.live(PULL_REQUEST_CHECK_MS)).toEqual([]);
  });
});
