import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import { DomainError, createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { KillTaskCommand, KillTaskHandler } from './control-task.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import {
  ApproveCardCommand,
  ApproveCardHandler,
  AskAgentToFixCommand,
  AskAgentToFixHandler,
  keepCheckpoint,
  RejectCardCommand,
  RejectCardHandler,
  StopAtCheckpointCommand,
  StopAtCheckpointHandler,
  SendBackExtras,
  WorkKeeping,
} from './review-card.js';

const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';

const BUILD: ChainStep[] = [
  { agent: 'builder', title: 'Build' },
  { agent: 'reviewer', title: 'Review' },
];

function cardInReview(
  app: FakeApp,
  resultText = HANDOFF,
  tasks: ChainStep[] = BUILD.slice(0, 1),
  projectId?: string,
): Card {
  const { cards, launcher } = app;
  const work = { kind: 'repo', repoPath: '/repo' } as const;
  const created = cards.save(
    createCard({ title: 'T', goal: 'G', work, tasks, ...(projectId ? { projectId } : {}) }, cards.context()),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
  return cards.save(finishTask(running, { kind: 'succeeded', resultText }, cards.context(), RULES));
}

const RULES = {
  isAgent: () => true,
  workspaceFor: () => ({ sessionId: 's2', worktreePath: '/wt/2', branch: 'task/2' }),
  reportWritten: false,
};

/** A builder → reviewer card whose reviewer finished too. */
function chainInReview(app: FakeApp): Card {
  const running = cardInReview(app, HANDOFF, BUILD);
  return app.cards.save(finishTask(running, { kind: 'succeeded', resultText: HANDOFF }, app.cards.context(), RULES));
}

/** The card's saved column each time one of its worktrees is removed. */
function columnsAtRemoval(app: FakeApp, card: Card): string[] {
  const columns: string[] = [];
  const remove = app.workspaces.remove.bind(app.workspaces);
  app.workspaces.remove = (spec) => {
    columns.push(app.store.get(card.id)?.column ?? 'missing');
    return remove(spec);
  };
  return columns;
}

/**
 * A project limited to one working card, its card in Needs review with `tasks`, and a second card of it waiting in
 * Ready for that place.
 */
async function fullProject(app: FakeApp, tasks?: ChainStep[]): Promise<{ card: Card; waiting: string }> {
  const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
  app.projects.setLimit(project.id, 1);
  const card = cardInReview(app, HANDOFF, tasks, project.id);
  const { cards } = app;
  const next = createCard(
    {
      title: 'Next',
      goal: 'G',
      work: { kind: 'repo', repoPath: '/repo' },
      projectId: project.id,
      tasks: [{ agent: 'builder', title: 'Build' }],
    },
    cards.context(),
  );
  const waiting = cards.save(moveCardToReady(cards.save(next), cards.context())).id;
  app.scheduler.fill();
  await settle();
  expect(app.store.get(waiting)?.column).toBe('ready');
  return { card, waiting };
}

function approve(app: FakeApp): ApproveCardHandler {
  return new ApproveCardHandler(
    app.cards,
    new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup),
    app.policy,
    app.scheduler,
  );
}

function reject(app: FakeApp): RejectCardHandler {
  return new RejectCardHandler(app.cards, app.scheduler, app.policy, new SendBackExtras(app.attachments, app.drafting));
}

describe(ApproveCardHandler.name, () => {
  it('starts the Ready card its project held once the approved card leaves Needs review', async () => {
    const app = fakeApp();
    const { card, waiting } = await fullProject(app);
    await approve(app).execute(new ApproveCardCommand(card.id));
    await settle();
    expect(app.store.get(card.id)?.column).toBe('done');
    expect(app.store.get(waiting)?.column).toBe('running');
  });

  it('refuses a card whose agents committed nothing, until the user finishes it without changes', async () => {
    const app = fakeApp();
    app.workspaces.branchCommits = [];
    const card = cardInReview(app);
    await expect(approve(app).execute(new ApproveCardCommand(card.id))).rejects.toThrow('made no changes');
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.workspaces.removed).toEqual([]);
    const view = await approve(app).execute(new ApproveCardCommand(card.id, undefined, [], true));
    expect(view.column).toBe('done');
  });

  it('approves a card whose commits git cannot read', async () => {
    const app = fakeApp();
    app.workspaces.failCommits = true;
    const card = cardInReview(app);
    expect((await approve(app).execute(new ApproveCardCommand(card.id))).column).toBe('done');
  });

  it('publishes the branch as a draft pull request, moves the card to Done and removes the worktree', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const task = card.tasks[0];

    const view = await approve(app).execute(new ApproveCardCommand(card.id));

    expect(view.column).toBe('done');
    expect(app.publisher.published).toEqual([
      {
        repoPath: '/repo',
        branch: task?.branch,
        title: 'T',
        body: expect.stringContaining('## Done\n\nA') as unknown,
      },
    ]);
    expect(app.store.get(card.id)?.pullRequestUrl).toBe('https://github.com/o/r/pull/1');
    expect(app.store.events.at(-1)).toMatchObject({
      type: 'card.approved',
      pullRequestUrl: 'https://github.com/o/r/pull/1',
    });
    expect(app.workspaces.removed).toEqual([
      { repoPath: '/repo', worktreePath: task?.worktreePath, branch: task?.branch },
    ]);
  });

  it('approves general work to Done without publishing, keeping its folder', async () => {
    const app = fakeApp();
    const { cards, launcher } = app;
    const created = cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'general' }, tasks: BUILD.slice(0, 1) }, cards.context()),
    );
    const ready = cards.save(moveCardToReady(created, cards.context()));
    const running = cards.save(startCard(ready, launcher.plan(ready, nextTask(ready)), cards.context()));
    const done = { kind: 'succeeded', resultText: HANDOFF } as const;
    const card = cards.save(finishTask(running, done, cards.context(), { ...RULES, reportWritten: true }));

    const view = await approve(app).execute(new ApproveCardCommand(card.id));

    expect(view.column).toBe('done');
    expect(app.publisher.published).toEqual([]);
    expect(app.workspaces.removed).toEqual([]);
    expect(app.store.events.at(-1)).not.toHaveProperty('pullRequestUrl');
  });

  it('keeps the card in Needs review and records nothing when publishing fails', async () => {
    const app = fakeApp();
    app.publisher.fail = true;
    const card = cardInReview(app);
    const before = app.store.events.length;
    await expect(approve(app).execute(new ApproveCardCommand(card.id))).rejects.toThrow('push rejected');
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.store.events).toHaveLength(before);
  });

  it('still approves when the worktree cannot be removed', async () => {
    const app = fakeApp();
    app.workspaces.failRemove = true;
    const card = cardInReview(app);
    const view = await approve(app).execute(new ApproveCardCommand(card.id));
    expect(view.column).toBe('done');
  });

  it('removes the worktrees before the card is saved as Done, so no page offers Merge PR mid-decision', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const columns = columnsAtRemoval(app, card);
    await approve(app).execute(new ApproveCardCommand(card.id));
    expect(columns).toEqual(['needs_review']);
    expect(app.store.get(card.id)?.column).toBe('done');
  });

  it('refuses a card whose task failed, before publishing anything', async () => {
    const app = fakeApp();
    const card = cardInReview(app, 'no note');
    await expect(approve(app).execute(new ApproveCardCommand(card.id))).rejects.toThrow(DomainError);
    expect(app.publisher.published).toEqual([]);
  });
});

describe('approving plan edits', () => {
  it('applies them and launches the next task, publishing nothing', async () => {
    const app = fakeApp();
    const card = cardInReview(app, `${HANDOFF}\n## Plan edits\n- add builder after 1: Docs. Reason: x`, BUILD);
    const view = await approve(app).execute(new ApproveCardCommand(card.id));
    await settle();
    expect(view.column).toBe('running');
    expect(view.chain.map((s) => `${s.agent}:${s.status}`)).toEqual([
      'builder:done',
      'builder:running',
      'reviewer:pending',
    ]);
    expect(app.publisher.published).toEqual([]);
    expect(app.runner.started).toHaveLength(1);
    expect(app.workspaces.prepared.at(-1)).toMatchObject({ base: card.tasks[0]?.branch });
  });
});

describe('approving a chain', () => {
  it('removes the worktree of every task that ran', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    await approve(app).execute(new ApproveCardCommand(card.id));
    expect(app.workspaces.removed.map((w) => w.worktreePath)).toEqual(card.tasks.map((t) => t.worktreePath));
  });
});

describe('rejecting a chain', () => {
  it('restarts the last task that can change files, fresh as the reviewer ran after it, and requeues it', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    await reject(app).execute(new RejectCardCommand(card.id, 'Handle errors'));
    await settle();
    expect(app.store.get(card.id)?.tasks.map((t) => t.status)).toEqual(['running', 'pending']);
    expect(app.runner.started[0]?.spec).toMatchObject({ taskId: card.tasks[0]?.id, resume: false });
  });

  it('goes back to the last task when the agents cannot be read', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    app.agents.failList = true;
    await reject(app).execute(new RejectCardCommand(card.id, 'Again'));
    await settle();
    expect(app.runner.started[0]?.spec.taskId).toBe(card.tasks[1]?.id);
  });
});

describe(RejectCardHandler.name, () => {
  it('writes the comment’s files, gives them to the task it goes back to and lists them in its input', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const file = { number: 1, name: 'still.png', mediaType: 'image/png', bytes: new Uint8Array([1, 2]) };
    await reject(app).execute(new RejectCardCommand(card.id, 'Still off, see [image 1]', true, [file]));
    await settle();
    expect(app.store.get(card.id)?.attachments).toEqual([
      { number: 1, name: 'still.png', mediaType: 'image/png', size: 2, taskId: card.tasks[0]?.id },
    ]);
    expect(app.store.events.find((e) => e.type === 'card.rejected')).toMatchObject({
      attachments: [{ number: 1, name: 'still.png' }],
    });
    expect(app.runner.started[0]?.spec.prompt).toContain(`[image 1] still.png: /attachments/${card.id}/1-still.png`);
    expect(app.store.lessons()).toHaveLength(1);
  });

  it('sends the card back to Running and continues the task’s session with the comment', async () => {
    const app = fakeApp();
    const card = cardInReview(app);

    const view = await reject(app).execute(new RejectCardCommand(card.id, 'Use other words'));
    await settle();

    expect(view.column).toBe('running');
    expect(app.store.events.slice(-2).map((e) => e.type)).toEqual(['card.rejected', 'task.reopened']);
    expect(app.runner.started[0]?.spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(app.runner.started[0]?.spec.prompt).toContain('Use other words');
    expect(app.store.lessons()).toEqual([]);
  });

  it('asks for a lesson for the agent the comment goes back to, saved with the rejection', async () => {
    const app = fakeApp();
    const card = chainInReview(app);

    await reject(app).execute(new RejectCardCommand(card.id, 'Run the tests first', true));

    expect(app.store.lessons()).toMatchObject([
      {
        cardId: card.id,
        taskId: card.tasks[0]?.id,
        agent: 'builder',
        comment: 'Run the tests first',
        status: 'drafting',
      },
    ]);
    expect(app.store.events.slice(-4).map((e) => e.type)).toEqual([
      'card.rejected',
      'task.reopened',
      'task.requeued',
      'lesson.requested',
    ]);
    await settle();
    expect(app.store.lessons()[0]?.status).toBe('proposed');
    expect(app.drafter.prompts[0]).toContain('Run the tests first');
  });

  it('refuses to run another session on a card over its cost limit', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const taskId = card.tasks[0]?.id ?? '';
    app.log.append({
      cardId: card.id,
      taskId,
      at: 'now',
      raw: '',
      summaries: [{ kind: 'result', text: 'x', costUsd: 6 }],
    });

    await expect(reject(app).execute(new RejectCardCommand(card.id, 'Again'))).rejects.toThrow(
      'has spent $6.00 of its $5.00 cost limit',
    );
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.runner.started).toHaveLength(0);
  });

  it('starts the builder in a fresh session in its own worktree when the reviewer ran after it', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    const builder = card.tasks[0];
    const prepared = app.workspaces.prepared.length;
    app.workspaces.branchCommits = ['abc1234 Add the button'];

    await reject(app).execute(new RejectCardCommand(card.id, 'Fix finding 1: the button is unlabelled'));
    await settle();

    const sessionId = app.store.get(card.id)?.tasks[0]?.sessionId;
    expect(sessionId).not.toBe('session-1');
    expect(app.store.events.find((e) => e.type === 'task.reopened')).toMatchObject({
      sessionId,
      fresh: 'later_work',
      previousSessionId: 'session-1',
    });
    const spec = app.runner.started[0]?.spec;
    expect(spec).toMatchObject({ sessionId, resume: false, worktreePath: builder?.worktreePath });
    expect(spec?.prompt).toMatch(/# Card: T[\s\S]*# Sent back: a fresh session[\s\S]*- abc1234 Add the button/);
    expect(spec?.prompt).toContain('Fix finding 1: the button is unlabelled');
    expect(app.workspaces.prepared).toHaveLength(prepared);
    // The builder was the chain's first task, so its commits are counted from the default branch.
    expect(app.workspaces.commitBases).toEqual([undefined]);
  });

  it('starts a fresh session when the task’s last run cost a lot, and resumes after a cheap one', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const taskId = card.tasks[0]?.id ?? '';
    app.log.append({
      cardId: card.id,
      taskId,
      at: 'now',
      raw: '',
      summaries: [{ kind: 'result', text: 'x', costUsd: 3.5 }],
    });

    await reject(app).execute(new RejectCardCommand(card.id, 'Again'));
    await settle();

    expect(app.store.events.find((e) => e.type === 'task.reopened')).toMatchObject({ fresh: 'costly_run' });
    expect(app.runner.started[0]?.spec.prompt).toContain('### Done\nA');
  });

  it('fails the task when its fresh session cannot start', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    app.workspaces.failCommits = true;

    await reject(app).execute(new RejectCardCommand(card.id, 'Fix it'));
    await settle();

    expect(app.runner.started).toEqual([]);
    expect(app.store.get(card.id)?.tasks[0]?.failure).toMatchObject({
      message: expect.stringContaining("Could not start the task's fresh session") as unknown,
    });
  });

  it('starts fresh again, never resuming, after a fresh session that could not start', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    app.workspaces.failCommits = true;
    await reject(app).execute(new RejectCardCommand(card.id, 'Fix finding 1'));
    await settle();
    const unstarted = app.store.get(card.id)?.tasks[0]?.sessionId;
    app.workspaces.failCommits = false;

    await reject(app).execute(new RejectCardCommand(card.id, 'Try again'));
    await settle();

    const spec = app.runner.started[0]?.spec;
    expect(spec?.resume).toBe(false);
    expect(spec?.sessionId).not.toBe(unstarted);
    expect(spec?.prompt).toMatch(/# Sent back: a fresh session[\s\S]*### Done\nA[\s\S]*Fix finding 1[\s\S]*Try again/);
    expect(app.store.events.filter((e) => e.type === 'task.reopened').at(-1)).toMatchObject({ fresh: 'later_work' });
  });

  it('starts fresh again when claude never spawned for the fresh session', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    await reject(app).execute(new RejectCardCommand(card.id, 'Fix finding 1'));
    await settle();
    const first = app.runner.started[0];
    first?.listener.onLine(JSON.stringify({ type: 'runner_error', message: 'Error: spawn claude ENOENT' }));
    first?.listener.onExit({ code: null });
    await settle();
    expect(app.store.get(card.id)?.tasks[0]?.status).toBe('failed');

    await reject(app).execute(new RejectCardCommand(card.id, 'Try again'));
    await settle();

    expect(app.runner.started[1]?.spec).toMatchObject({ resume: false });
    expect(app.runner.started[1]?.spec.sessionId).not.toBe(first?.spec.sessionId);
  });

  it('resumes a fresh session once claude started it, after it failed', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    await reject(app).execute(new RejectCardCommand(card.id, 'Fix finding 1'));
    await settle();
    const first = app.runner.started[0];
    first?.listener.onLine(JSON.stringify({ type: 'system', subtype: 'init', model: 'opus' }));
    first?.listener.onExit({ code: 1 });
    await settle();
    expect(app.store.get(card.id)?.tasks[0]?.status).toBe('failed');

    await reject(app).execute(new RejectCardCommand(card.id, 'Keep going from where you stopped'));
    await settle();

    expect(app.runner.started[1]?.spec).toMatchObject({ resume: true, sessionId: first?.spec.sessionId });
  });

  it('starts fresh again after a fresh send-back stopped while it waited for a slot', async () => {
    const app = fakeApp();
    const card = chainInReview(app);
    app.log.usage = { fiveHourUtilization: 0.9, fiveHourResetsAt: '2099-01-01T00:00:00.000Z' };
    await reject(app).execute(new RejectCardCommand(card.id, 'Fix finding 1'));
    expect(app.store.get(card.id)?.tasks[0]).toMatchObject({ status: 'paused', heldStart: { kind: 'fresh' } });
    await new KillTaskHandler(app.cards, app.runner, app.scheduler).execute(new KillTaskCommand(card.id));
    app.log.usage = undefined;

    await reject(app).execute(new RejectCardCommand(card.id, 'Fix finding 1'));
    await settle();

    const spec = app.runner.started[0]?.spec;
    expect(spec?.resume).toBe(false);
    expect(spec?.prompt).toContain('# Sent back: a fresh session');
    // The same comment twice is said once.
    expect(spec?.prompt).not.toContain('An earlier send-back comment');
  });

  it('refuses an empty comment and starts nothing', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    await expect(reject(app).execute(new RejectCardCommand(card.id, ' '))).rejects.toThrow(DomainError);
    expect(app.runner.started).toEqual([]);
  });
});

const PROTOTYPE: ChainStep[] = [{ agent: 'builder', title: 'Prototype', checkpoint: 'fresh' }, ...BUILD];

describe('approving at a checkpoint', () => {
  it('needs a note, keeps the checkpoint’s branch with no pull request, and starts the next task fresh', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    const branch = card.tasks[0]?.branch;
    await expect(approve(app).execute(new ApproveCardCommand(card.id))).rejects.toThrow('needs a note');
    expect(app.publisher.kept).toEqual([]);

    const view = await approve(app).execute(new ApproveCardCommand(card.id, 'Go with B'));
    await settle();

    expect(view.column).toBe('running');
    expect(app.publisher.published).toEqual([]);
    expect(app.publisher.kept).toEqual([{ repoPath: '/repo', branch }]);
    const saved = app.store.get(card.id);
    expect(saved?.tasks[0]?.checkpointPassed).toEqual({
      note: 'Go with B',
      recordBranch: branch,
      recordUrl: `https://github.com/o/r/tree/${String(branch)}`,
    });
    expect(app.workspaces.prepared.at(-1)).toMatchObject({ branch: saved?.tasks[1]?.branch });
    expect(app.workspaces.prepared.at(-1)?.base).toBeUndefined();
    expect(app.runner.started.at(-1)?.spec.prompt).toContain('The user, at this checkpoint: Go with B');
  });

  it('holds the next task while plan usage holds new starts, and starts it fresh once usage allows', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    app.log.usage = { fiveHourUtilization: 0.9, fiveHourResetsAt: '2099-01-01T00:00:00.000Z' };

    await approve(app).execute(new ApproveCardCommand(card.id, 'Go with B'));
    await settle();
    expect(app.store.get(card.id)?.tasks[1]).toMatchObject({ status: 'paused', heldStart: { kind: 'launch' } });
    expect(app.workspaces.prepared).toHaveLength(0);

    app.log.usage = { fiveHourUtilization: 0.1 };
    app.scheduler.fill();
    await settle();
    expect(app.store.get(card.id)?.tasks[1]?.status).toBe('running');
    expect(app.runner.started.at(-1)?.spec).toMatchObject({ resume: false });
    expect(app.runner.started.at(-1)?.spec.prompt).toContain('The user, at this checkpoint: Go with B');
  });

  it('sends back a held next task killed before it started in a new session, with the comment', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    app.log.usage = { fiveHourUtilization: 0.9, fiveHourResetsAt: '2099-01-01T00:00:00.000Z' };
    await approve(app).execute(new ApproveCardCommand(card.id, 'Go with B'));
    await new KillTaskHandler(app.cards, app.runner, app.scheduler).execute(new KillTaskCommand(card.id));
    expect(app.store.get(card.id)?.tasks[1]?.failure).toEqual({ kind: 'stopped_by_user', beforeStart: true });

    app.log.usage = { fiveHourUtilization: 0.1 };
    await reject(app).execute(new RejectCardCommand(card.id, 'Use plan C instead'));
    await settle();
    expect(app.workspaces.prepared).toHaveLength(1);
    const spec = app.runner.started.at(-1)?.spec;
    expect(spec).toMatchObject({ resume: false, sessionId: app.store.get(card.id)?.tasks[1]?.sessionId });
    expect(spec?.prompt).toContain('The user, at this checkpoint: Go with B');
    expect(spec?.prompt).toContain('sent this task back before it started, with this comment:\n\nUse plan C instead');
  });

  it('writes the note’s files, keeps them with the note and lists them for the next task', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    const file = { number: 1, name: 'pick.png', mediaType: 'image/png', bytes: new Uint8Array([1, 2, 3]) };
    await approve(app).execute(new ApproveCardCommand(card.id, 'Like [image 1]', [file]));
    await settle();

    expect(app.attachmentFiles.saved.has(`/attachments/${card.id}/1-pick.png`)).toBe(true);
    const saved = app.store.get(card.id);
    const kept = { number: 1, name: 'pick.png', mediaType: 'image/png', size: 3 };
    expect(saved?.attachments).toEqual([{ ...kept, taskId: card.tasks[0]?.id }]);
    expect(saved?.tasks[0]?.checkpointPassed?.attachments).toEqual([kept]);
    expect(app.store.events.find((e) => e.type === 'card.checkpoint_passed')).toMatchObject({ attachments: [kept] });
    expect(app.runner.started.at(-1)?.spec.prompt).toContain(`[image 1] pick.png: /attachments/${card.id}/1-pick.png`);
  });

  it('refuses files with an approval that is not at a checkpoint', async () => {
    const app = fakeApp();
    const card = cardInReview(app);
    const file = { number: 1, name: 'a.txt', mediaType: 'text/plain', bytes: new Uint8Array([1]) };
    await expect(approve(app).execute(new ApproveCardCommand(card.id, undefined, [file]))).rejects.toThrow(
      'only at a checkpoint',
    );
    expect(app.publisher.published).toEqual([]);
  });

  it('leaves the card at the checkpoint when its branch cannot be pushed', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    app.publisher.fail = true;
    await expect(approve(app).execute(new ApproveCardCommand(card.id, 'B'))).rejects.toThrow('push rejected');
    expect(app.store.get(card.id)?.column).toBe('needs_review');
  });
});

describe(StopAtCheckpointHandler.name, () => {
  function stop(app: FakeApp): StopAtCheckpointHandler {
    return new StopAtCheckpointHandler(
      app.cards,
      new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup),
      app.policy,
      app.scheduler,
    );
  }

  it('starts the Ready card its project held once the stopped card leaves Needs review', async () => {
    const app = fakeApp();
    const { card, waiting } = await fullProject(app, PROTOTYPE);
    await stop(app).execute(new StopAtCheckpointCommand(card.id, 'Not worth it'));
    await settle();
    expect(app.store.get(card.id)?.column).toBe('done');
    expect(app.store.get(waiting)?.column).toBe('running');
  });

  it('keeps the branch, cancels the rest of the chain, moves the card to Done and removes the worktree', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    const view = await stop(app).execute(new StopAtCheckpointCommand(card.id, 'Not worth it'));
    expect(view.column).toBe('done');
    expect(app.publisher.kept).toHaveLength(1);
    expect(app.store.get(card.id)?.tasks.map((t) => t.status)).toEqual(['done', 'cancelled', 'cancelled']);
    expect(app.workspaces.removed).toHaveLength(1);
  });

  it('removes the worktree before the card is saved as Done', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    const columns = columnsAtRemoval(app, card);
    await stop(app).execute(new StopAtCheckpointCommand(card.id, 'Not worth it'));
    expect(columns).toEqual(['needs_review']);
  });

  it('keeps the note’s files as a record of the decision', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    const file = { number: 1, name: 'why.txt', mediaType: 'text/plain', bytes: new Uint8Array([1]) };
    await stop(app).execute(new StopAtCheckpointCommand(card.id, 'See [file 1]', [file]));
    expect(app.attachmentFiles.saved.has(`/attachments/${card.id}/1-why.txt`)).toBe(true);
    expect(app.store.events.find((e) => e.type === 'card.stopped_at_checkpoint')).toMatchObject({
      attachments: [{ number: 1, name: 'why.txt' }],
    });
  });

  it('refuses an empty note, and a card that does not wait at a checkpoint', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    await expect(stop(app).execute(new StopAtCheckpointCommand(card.id, ' '))).rejects.toThrow('needs a note');
    const plain = chainInReview(app);
    await expect(stop(app).execute(new StopAtCheckpointCommand(plain.id, 'x'))).rejects.toBeInstanceOf(DomainError);
  });
});

describe('keepCheckpoint', () => {
  it('keeps nothing for general work, or for a card that does not wait at a checkpoint', async () => {
    const app = fakeApp();
    const card = cardInReview(app, HANDOFF, PROTOTYPE);
    expect(await keepCheckpoint(app.publisher, { ...card, work: { kind: 'general' } })).toEqual({});
    expect(await keepCheckpoint(app.publisher, chainInReview(app))).toEqual({});
    expect(app.publisher.kept).toEqual([]);
  });
});

describe(AskAgentToFixHandler.name, () => {
  it('sends a failed task back to its agent with what to fix, continuing its own session', async () => {
    const app = fakeApp();
    const asked = cardInReview(app, 'no note');
    expect(asked.column).toBe('running');
    const failed = app.cards.save(
      finishTask(asked, { kind: 'succeeded', resultText: 'no note' }, app.cards.context(), RULES),
    );
    expect(failed.column).toBe('needs_review');
    const handler = new AskAgentToFixHandler(app.cards, app.scheduler, app.policy);
    expect((await handler.execute(new AskAgentToFixCommand(failed.id))).column).toBe('running');
    await settle();
    const spec = app.runner.started.at(-1)?.spec;
    expect(spec).toMatchObject({ sessionId: 'session-1', resume: true });
    expect(spec?.prompt).toContain('Your handoff note lacks done, found, left, risks.');
  });

  it('refuses a card whose agent has nothing to fix', async () => {
    const app = fakeApp();
    const handler = new AskAgentToFixHandler(app.cards, app.scheduler, app.policy);
    await expect(handler.execute(new AskAgentToFixCommand(cardInReview(app).id))).rejects.toThrow(DomainError);
  });
});
