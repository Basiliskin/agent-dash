import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { pauseTask, requestResume } from '../domain/control.js';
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
    new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup),
    app.policy,
    app.scheduler,
  );
const update = (app: FakeApp) => new UpdatePullRequestHandler(app.cards, app.publisher, app.policy, app.scheduler);

/** Builder-only cards moved to Ready and started, filling the fake app's two slots, then one more left in Ready. */
async function fullSlots(app: FakeApp): Promise<{ running: string[]; ready: string }> {
  const { cards } = app;
  const work = { kind: 'repo', repoPath: '/repo' } as const;
  const make = (title: string, tasks: ChainStep[]): string => {
    const created = cards.save(createCard({ title, goal: 'G', work, tasks }, cards.context()));
    return cards.save(moveCardToReady(created, cards.context())).id;
  };
  const running = [make('Halfway', BUILD), make('Early', BUILD)];
  app.scheduler.fill();
  await settle();
  finish(app, cards.load(running[0] ?? ''));
  await settle();
  const ready = make('Waiting', BUILD);
  return { running, ready };
}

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

  it('with every slot taken, bumps the running card least far through its chain, which resumes first after', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    const { running, ready } = await fullSlots(app);
    const [halfway = '', early = ''] = running;
    app.publisher.updateOutcome = 'conflicts';

    await update(app).execute(new UpdatePullRequestCommand(card.id));
    await settle();

    const earlyTask = app.cards.load(early).tasks[0];
    expect(earlyTask).toMatchObject({ status: 'paused', bumped: true });
    expect(app.runner.stopped).toEqual([earlyTask?.id]);
    expect(app.store.history(early).at(-1)).toMatchObject({ type: 'task.bumped', byCardId: card.id });
    expect(app.cards.load(card.id).tasks[2]?.status).toBe('running');
    expect(app.cards.load(halfway).tasks[1]?.status).toBe('running');
    expect(app.scheduler.capacity().running).toBe(2);

    const fixing = app.cards.load(card.id).tasks[2];
    const listener = app.session.listener(card.id, fixing?.id ?? '', 40);
    listener.onLine(JSON.stringify({ type: 'result', result: HANDOFF, is_error: false }));
    listener.onExit({ code: 0 });
    await settle();

    expect(app.cards.load(early).tasks[0]?.status).toBe('running');
    expect(app.cards.load(ready).column).toBe('ready');
  });

  it('takes a free slot ahead of paused tasks waiting for one', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    const { running } = await fullSlots(app);
    const early = app.cards.load(running[1] ?? '');
    const paused = app.cards.save(pauseTask(early, 0, app.cards.context()));
    app.cards.save(requestResume(paused, app.cards.context()));
    app.publisher.updateOutcome = 'conflicts';

    await update(app).execute(new UpdatePullRequestCommand(card.id));

    expect(app.cards.load(card.id).tasks[2]?.status).toBe('running');
    expect(app.cards.load(early.id).tasks[0]?.status).toBe('paused');
    expect(app.runner.stopped).toEqual([]);
  });

  it('bumps nothing when the task settles while its session stops', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    const { running } = await fullSlots(app);
    const early = running[1] ?? '';
    app.runner.stop = (taskId) => {
      app.runner.stopped.push(taskId);
      finish(app, app.cards.load(early));
      return Promise.resolve(true);
    };
    app.publisher.updateOutcome = 'conflicts';

    await update(app).execute(new UpdatePullRequestCommand(card.id));

    expect(app.cards.load(early).tasks.map((t) => t.status)).toEqual(['done', 'running']);
    expect(app.store.history(early).some((e) => e.type === 'task.bumped')).toBe(false);
  });

  it('is held, bumping nobody, while plan usage holds new starts or every running card resolves conflicts', async () => {
    const app = fakeApp();
    const card = await approvedCard(app);
    await fullSlots(app);
    app.publisher.updateOutcome = 'conflicts';
    app.log.usage = { fiveHourUtilization: 0.9, fiveHourResetsAt: '2099-01-01T00:00:00.000Z' };

    await update(app).execute(new UpdatePullRequestCommand(card.id));

    expect(app.cards.load(card.id).tasks[2]).toMatchObject({ status: 'paused', heldStart: { kind: 'launch' } });
    expect(app.runner.stopped).toEqual([]);
  });

  it('is held, bumping nobody, while another card of its one-at-a-time project runs', async () => {
    const app = fakeApp();
    const project = await app.projects.create({ name: 'solo', description: '', folder: '/repo' });
    app.projects.setOneAtATime(project.id, true);
    const approved = await approvedCard(app);
    const card = app.cards.save({ card: { ...approved, projectId: project.id }, events: [] });
    const { cards } = app;
    const work = { kind: 'repo', repoPath: '/repo' } as const;
    const other = cards.save(
      createCard({ title: 'Other', goal: 'G', work, tasks: BUILD, projectId: project.id }, cards.context()),
    );
    cards.save(moveCardToReady(other, cards.context()));
    app.scheduler.fill();
    await settle();
    app.publisher.updateOutcome = 'conflicts';

    await update(app).execute(new UpdatePullRequestCommand(card.id));

    expect(app.cards.load(card.id).tasks[2]).toMatchObject({ status: 'paused', heldStart: { kind: 'launch' } });
    expect(app.runner.stopped).toEqual([]);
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
