import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { ApproveCardCommand, ApproveCardHandler, WorkKeeping } from './review-card.js';
import {
  GetPullRequestHandler,
  GetPullRequestQuery,
  UpdatePullRequestCommand,
  UpdatePullRequestHandler,
} from './update-pull-request.js';

const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';
const URL = 'https://github.com/o/r/pull/1';
const BUILD: ChainStep[] = [
  { agent: 'builder', title: 'Build' },
  { agent: 'reviewer', title: 'Review' },
];

/** Runs the card's running task to the end, as its session finishing would. */
function finish(app: FakeApp, card: Card): Card {
  const rules = {
    isAgent: () => true,
    workspaceFor: (task: { id: string }) => ({
      sessionId: `s-${task.id}`,
      ...app.workspaces.plan({ repoPath: '/repo', taskId: task.id }),
    }),
    reportWritten: false,
  };
  return app.cards.save(finishTask(card, { kind: 'succeeded', resultText: HANDOFF }, app.cards.context(), rules));
}

/** A builder → reviewer card the user approved: Done, with a pull request from the reviewer's branch. */
async function approvedCard(app: FakeApp): Promise<Card> {
  const { cards, launcher } = app;
  const work = { kind: 'repo', repoPath: '/repo' } as const;
  const created = cards.save(createCard({ title: 'T', goal: 'G', work, tasks: BUILD }, cards.context()));
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(startCard(ready, launcher.plan(ready, nextTask(ready)), cards.context()));
  const inReview = finish(app, finish(app, running));
  await approve(app).execute(new ApproveCardCommand(inReview.id));
  return cards.load(inReview.id);
}

const approve = (app: FakeApp) =>
  new ApproveCardHandler(
    app.cards,
    new WorkKeeping(app.publisher, app.attachments, app.tickets),
    app.policy,
    app.scheduler,
  );
const update = (app: FakeApp) => new UpdatePullRequestHandler(app.cards, app.publisher, app.policy, app.scheduler);

describe(GetPullRequestHandler.name, () => {
  it('is the Done card’s pull request as GitHub sees it', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    app.publisher.pullRequest = {
      state: 'open',
      mergeable: 'conflicts',
      base: 'main',
      head: 'task/x',
      checks: 'passing',
    };
    const view = await new GetPullRequestHandler(app.cards, app.publisher).execute(new GetPullRequestQuery(card.id));
    expect(view).toEqual({ url: URL, state: 'open', mergeable: 'conflicts', base: 'main', checks: 'passing' });
  });
});

describe(UpdatePullRequestHandler.name, () => {
  it('pushes a clean merge of the base and records it, leaving the card Done', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);

    const view = await update(app).execute(new UpdatePullRequestCommand(card.id));

    expect(view).toMatchObject({ outcome: 'updated', base: 'main', card: { column: 'done' } });
    expect(app.publisher.updated).toEqual([{ repoPath: '/repo', pullRequestUrl: URL, branch: card.tasks[1]?.branch }]);
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.branch_updated', base: 'main' });
  });

  it('records nothing when the branch has the base already', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    const before = app.store.history(card.id).length;
    app.publisher.updateOutcome = 'up_to_date';

    expect(await update(app).execute(new UpdatePullRequestCommand(card.id))).toMatchObject({ outcome: 'up_to_date' });
    expect(app.store.history(card.id)).toHaveLength(before);
  });

  it('on conflicts, adds a task for the last agent that changes files, and approving it pushes to the same pull request', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    app.publisher.updateOutcome = 'conflicts';

    const view = await update(app).execute(new UpdatePullRequestCommand(card.id));
    await settle();

    expect(view).toMatchObject({ outcome: 'conflicts', card: { column: 'running' } });
    const running = app.cards.load(card.id);
    const fixing = running.tasks[2];
    expect(fixing).toMatchObject({ agent: 'builder', status: 'running', updatesFrom: 'main' });
    expect(app.workspaces.prepared.at(-1)).toMatchObject({
      branch: fixing?.branch,
      base: card.tasks[1]?.branch,
      merge: 'origin/main',
    });
    expect(app.runner.started.at(-1)?.spec.prompt).toContain('has already started `git merge origin/main`');

    const done = await approve(app).execute(new ApproveCardCommand(finish(app, running).id));

    expect(done.column).toBe('done');
    expect(app.publisher.published.at(-1)).toMatchObject({ branch: fixing?.branch, pullRequestUrl: URL });
    expect(app.cards.load(card.id).pullRequestUrl).toBe(URL);
  });

  it('does not let the conflict task finish until the merge of the base is committed on its branch', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    app.publisher.updateOutcome = 'conflicts';
    await update(app).execute(new UpdatePullRequestCommand(card.id));
    await settle();
    app.workspaces.merged = false;
    const fixing = app.cards.load(card.id).tasks[2];

    const listener = app.session.listener(card.id, fixing?.id ?? '', 40);
    listener.onLine(JSON.stringify({ type: 'result', result: HANDOFF, is_error: false }));
    listener.onExit({ code: 0 });
    await settle();

    expect(app.store.history(card.id).at(-1)).toMatchObject({
      type: 'task.fix_requested',
      reason: { kind: 'merge_unfinished', base: 'main' },
    });
    expect(app.runner.started.at(-1)?.spec.prompt).toContain('`git commit --no-edit` to finish the merge');
  });

  it('records nothing when git or GitHub fails', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    const before = app.store.history(card.id).length;
    app.publisher.fail = true;

    await expect(update(app).execute(new UpdatePullRequestCommand(card.id))).rejects.toThrow('Could not fetch main');
    expect(app.store.history(card.id)).toHaveLength(before);
  });

  it('refuses to start the conflict task on a card over its cost limit', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    app.publisher.updateOutcome = 'conflicts';
    const summaries = [{ kind: 'result', text: 'x', costUsd: 6 }] as const;
    app.log.append({ cardId: card.id, taskId: card.tasks[0]?.id ?? '', at: 'now', raw: '', summaries: [...summaries] });

    await expect(update(app).execute(new UpdatePullRequestCommand(card.id))).rejects.toThrow('cost limit');
    expect(app.store.get(card.id)?.column).toBe('done');
  });
});
