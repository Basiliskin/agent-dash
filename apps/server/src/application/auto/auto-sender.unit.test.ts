import { describe, expect, it } from 'vitest';
import { AUTO_WAIT_MS } from '../../domain/auto.js';
import { autoApp, events, finishRunning, idle, stopped, type AutoApp } from './auto-fakes.test.js';
import { finishTask } from '../../domain/chain.js';
import { PULL_REQUEST_CHECK_MS } from './auto-replies.js';
import { AutoSender } from './auto-sender.js';
import { UpdatePullRequestCommand, UpdatePullRequestHandler } from '../update-pull-request.js';
import { RULES } from './auto-fakes.test.js';

describe(AutoSender.name, () => {
  it('answers a question round with the recommended answers', async () => {
    const app = autoApp();
    const card = stopped(app, 'asks');
    await app.timers.pass(AUTO_WAIT_MS);
    expect(events(app, 'card.questions_answered')).toEqual([
      expect.objectContaining({ auto: true, answers: [expect.objectContaining({ answer: 'No' })] }),
    ]);
    expect(app.store.get(card.id)?.column).toBe('running');
  });

  it('sends a failed task back, and leaves it to the user after two send-backs', async () => {
    const app = autoApp();
    const card = stopped(app, 'fails');
    const task = card.tasks[0]?.id ?? '';
    await app.timers.pass(AUTO_WAIT_MS);
    expect(events(app, 'card.rejected')).toEqual([
      expect.objectContaining({ auto: true, returnedToTaskId: task, comment: 'Keep going from where you stopped' }),
    ]);

    const fail = () => {
      const running = app.cards.load(card.id);
      const reason = { kind: 'turn_limit', turns: 61, limit: 60 } as const;
      app.cards.save(finishTask(running, { kind: 'failed', reason }, app.cards.context(), RULES));
    };
    fail();
    await app.timers.pass(AUTO_WAIT_MS);
    fail();
    expect(app.timers.live(AUTO_WAIT_MS)).toEqual([]);
    expect(app.replies.view().cards[card.id]).toEqual({ on: true, held: 'Auto sent builder back 2 times already' });
  });

  it('updates a Done card’s conflicting pull request from main, checking GitHub every minute', async () => {
    const app = autoApp();
    const card = stopped(app);
    await app.replies.sendNow(card.id);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'conflicts' };
    app.publisher.updateOutcome = 'conflicts';

    app.replies.onApplicationBootstrap();
    await idle();
    expect(app.replies.view().cards[card.id]?.pending?.reply).toBe('Update from main');
    expect(app.timers.live(PULL_REQUEST_CHECK_MS)).toHaveLength(1);

    await app.timers.pass(AUTO_WAIT_MS);
    expect(events(app, 'card.reopened_for_conflicts')).toEqual([expect.objectContaining({ auto: true })]);
    expect(app.store.get(card.id)?.column).toBe('running');

    await app.timers.pass(PULL_REQUEST_CHECK_MS);
    expect(app.timers.live(PULL_REQUEST_CHECK_MS)).toHaveLength(1);
  });

  it('approves the conflicts fixed, and leaves the pull request alone after, with no fresh word from GitHub', async () => {
    const app = await conflicting();
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.updated).toHaveLength(1);

    const card = finishRunning(app, onlyCard(app));
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.store.get(card.id)?.column).toBe('done');
    expect(events(app, 'card.approved')).toHaveLength(2);
    expect(app.replies.view().cards[card.id]?.pending).toBeUndefined();
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.updated).toHaveLength(1);
  });

  it('runs Update from main once when the branch is already up to date, not again every few seconds', async () => {
    const app = await conflicting();
    app.publisher.updateOutcome = 'up_to_date';
    await app.timers.pass(AUTO_WAIT_MS);
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.updated).toHaveLength(1);
    expect(app.replies.view().cards[onlyCard(app)]?.pending).toBeUndefined();
  });

  it('forgets the conflicts once the user runs Update from main after pressing Undo', async () => {
    const app = await conflicting();
    const id = onlyCard(app);
    app.replies.undo(id);
    await new UpdatePullRequestHandler(app.cards, app.publisher, app.policy, app.scheduler).execute(
      new UpdatePullRequestCommand(id),
    );
    finishRunning(app, id);
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.store.get(id)?.column).toBe('done');
    expect(app.replies.view().cards[id]?.pending).toBeUndefined();
  });
});

/** A Done card whose pull request GitHub says conflicts, with Auto's Update from main waiting to be sent. */
async function conflicting(): Promise<AutoApp> {
  const app = autoApp();
  const card = stopped(app);
  await app.replies.sendNow(card.id);
  app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'conflicts' };
  app.publisher.updateOutcome = 'conflicts';
  app.replies.onApplicationBootstrap();
  await idle();
  expect(app.replies.view().cards[card.id]?.pending?.reply).toBe('Update from main');
  return app;
}

function onlyCard(app: AutoApp): string {
  const [card] = app.cards.all();
  if (!card) throw new Error('no card');
  return card.id;
}
