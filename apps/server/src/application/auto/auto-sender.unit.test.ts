import { describe, expect, it } from 'vitest';
import { AUTO_WAIT_MS } from '../../domain/auto.js';
import { autoApp, events, idle, stopped } from './auto-fakes.test.js';
import { finishTask } from '../../domain/chain.js';
import { PULL_REQUEST_CHECK_MS } from './auto-replies.js';
import { AutoSender } from './auto-sender.js';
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
});
