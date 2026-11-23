import { describe, expect, it } from 'vitest';
import { AUTO_WAIT_MS } from '../../domain/auto.js';
import { SetCardAutoMergeCommand, SetCardAutoMergeHandler } from './auto-commands.js';
import { autoApp, events, idle, stopped, type AutoApp } from './auto-fakes.test.js';
import { PULL_REQUEST_CHECK_MS } from './auto-replies.js';

const MERGE = 'Merge the pull request';

/** A Done card whose pull request is open, with Auto merge turned on by the user and GitHub asked once. */
async function toMerge(app: AutoApp = autoApp()): Promise<{ app: AutoApp; id: string }> {
  const card = stopped(app);
  await app.replies.sendNow(card.id);
  await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(card.id, true));
  app.replies.onApplicationBootstrap();
  await idle();
  return { app, id: card.id };
}

describe('Auto merge', () => {
  it('merges once GitHub says it can and every check passed, after the wait, as Auto’s merge', async () => {
    const { app, id } = await toMerge();
    expect(app.replies.view().cards[id]).toMatchObject({ autoMerge: true, pending: { reply: MERGE } });
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.merged).toEqual(['https://github.com/o/r/pull/1']);
    expect(events(app, 'card.pull_request_merged')).toEqual([expect.objectContaining({ auto: true })]);
    expect(app.store.get(id)?.pullRequestMergedAt).toBeDefined();
    expect(app.replies.view().cards[id]?.pending).toBeUndefined();
  });

  it('works with Auto off, and waits for GitHub to answer before it plans a merge', async () => {
    const app = autoApp();
    const card = stopped(app);
    await app.replies.sendNow(card.id);
    app.state.saveSetting(false);
    await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(card.id, true));
    expect(app.replies.view().cards[card.id]?.mergeWaits).toBe('Waiting for GitHub to say whether it can merge');
    app.replies.onApplicationBootstrap();
    await idle();
    expect(app.replies.view().cards[card.id]?.pending?.reply).toBe(MERGE);
  });

  it('waits while checks run, and merges at the next look once they pass', async () => {
    const app = autoApp();
    app.publisher.pullRequest = { ...app.publisher.pullRequest, checks: 'pending' };
    const { id } = await toMerge(app);
    expect(app.replies.view().cards[id]).toMatchObject({ mergeWaits: 'Checks are still running' });
    expect(app.replies.view().cards[id]?.pending).toBeUndefined();
    app.publisher.pullRequest = { ...app.publisher.pullRequest, checks: 'passing' };
    await app.timers.pass(PULL_REQUEST_CHECK_MS);
    expect(app.replies.view().cards[id]?.pending?.reply).toBe(MERGE);
  });

  it('asks GitHub again before it merges, and does not merge when a check failed during the wait', async () => {
    const { app, id } = await toMerge();
    app.publisher.pullRequest = { ...app.publisher.pullRequest, checks: 'failing' };
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.merged).toEqual([]);
    expect(app.replies.view().cards[id]).toMatchObject({ autoMerge: true, mergeWaits: 'A check failed' });
  });

  it('turns off when the user presses Undo, so the merge is theirs until they turn it on again', async () => {
    const { app, id } = await toMerge();
    app.replies.undo(id);
    expect(events(app, 'card.auto_undone')).toEqual([expect.objectContaining({ reply: MERGE, merge: true })]);
    expect(app.replies.view().cards[id]).toEqual({ on: true });
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.merged).toEqual([]);

    app.publisher.pullRequest = { ...app.publisher.pullRequest, checks: 'pending' };
    await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(id, true));
    expect(app.replies.view().cards[id]?.mergeWaits).toBe('Waiting for GitHub to say whether it can merge');
    await idle();
    expect(app.replies.view().cards[id]).toMatchObject({ mergeWaits: 'Checks are still running' });
    expect(app.replies.view().cards[id]?.pending).toBeUndefined();
  });

  it('merges a card turned back on only once GitHub answers anew, not on what it said before', async () => {
    const { app, id } = await toMerge();
    app.replies.undo(id);
    await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(id, true));
    expect(app.replies.view().cards[id]?.pending).toBeUndefined();
    await idle();
    expect(app.replies.view().cards[id]?.pending?.reply).toBe(MERGE);
  });

  it('plans nothing from GitHub’s answer to a switch set just before the server stopped', async () => {
    const { app, id } = await toMerge();
    app.replies.undo(id);
    await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(id, true));
    app.replies.onApplicationShutdown();
    await idle();
    expect(app.replies.view().cards[id]?.pending).toBeUndefined();
  });

  it('does not merge when GitHub cannot answer just before the merge', async () => {
    const { app, id } = await toMerge();
    app.publisher.status = () => Promise.reject(new Error('gh is down'));
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.merged).toEqual([]);
    expect(events(app, 'card.auto_failed')).toEqual([]);
    expect(app.replies.view().cards[id]).toMatchObject({
      autoMerge: true,
      mergeWaits: 'GitHub could not be read: gh is down',
    });
  });

  it('says on the card while GitHub cannot be read, and plans the merge once it answers again', async () => {
    const { app, id } = await toMerge();
    app.replies.undo(id);
    const status = app.publisher.status.bind(app.publisher);
    app.publisher.status = () => Promise.reject(new Error('gh: HTTP 502'));
    await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(id, true));
    await idle();
    expect(app.replies.view().cards[id]?.mergeWaits).toBe('GitHub could not be read: gh: HTTP 502');
    app.publisher.status = status;
    await app.timers.pass(PULL_REQUEST_CHECK_MS);
    expect(app.replies.view().cards[id]).toMatchObject({ pending: { reply: MERGE } });
    expect(app.replies.view().cards[id]?.mergeWaits).toBeUndefined();
  });

  it('turns off and says why when GitHub refuses the merge', async () => {
    const { app, id } = await toMerge();
    app.publisher.mergeRefusal = 'review required';
    await app.timers.pass(AUTO_WAIT_MS);
    const [failed] = events(app, 'card.auto_failed');
    expect(failed).toMatchObject({ merge: true });
    expect(failed?.type === 'card.auto_failed' && failed.message).toContain('review required');
    expect(app.store.get(id)?.autoMerge).toBeUndefined();
    expect(app.replies.view().cards[id]?.mergeStopped).toContain('review required');
  });

  it('lets Auto resolve conflicts after the user undid its merge', async () => {
    const { app, id } = await toMerge();
    app.replies.undo(id);
    app.publisher.pullRequest = { ...app.publisher.pullRequest, mergeable: 'conflicts' };
    await app.timers.pass(PULL_REQUEST_CHECK_MS);
    expect(app.replies.view().cards[id]?.pending?.reply).toBe('Update from main');
    expect(app.replies.view().cards[id]?.held).toBeUndefined();
  });

  it('is refused once its pull request is merged', async () => {
    const { app, id } = await toMerge();
    await app.timers.pass(AUTO_WAIT_MS);
    await expect(
      new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(id, false)),
    ).rejects.toThrow('Its pull request is merged already');
  });

  it('forgets what GitHub said once the card is approved again, and merges only after GitHub answers anew', async () => {
    const app = autoApp();
    const card = stopped(app);
    await new SetCardAutoMergeHandler(app.cards, app.replies).execute(new SetCardAutoMergeCommand(card.id, true));
    app.replies.onApplicationBootstrap();
    await idle();
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.store.get(card.id)?.column).toBe('done');
    expect(app.replies.view().cards[card.id]?.pending).toBeUndefined();
    await app.timers.pass(PULL_REQUEST_CHECK_MS);
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.merged).toHaveLength(1);
  });
});
