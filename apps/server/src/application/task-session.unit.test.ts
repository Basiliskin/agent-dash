import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, startCard, type Card } from '../domain/card.js';
import { killTask } from '../domain/control.js';
import { createProject, setProjectCheck } from '../domain/project.js';
import { fakeApp, settle } from './fakes.test.js';
import { TaskSession } from './task-session.js';

const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';
const result = (text: string, isError = false): string =>
  JSON.stringify({ type: 'result', result: text, is_error: isError });

function runningApp(projectId?: string) {
  const app = fakeApp();
  const { cards } = app;
  const work = { kind: 'repo', repoPath: '/r' } as const;
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const created = cards.save(
    createCard(
      { title: 'T', goal: 'G', work, tasks, ...(projectId === undefined ? {} : { projectId }) },
      cards.context(),
    ),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const card: Card = cards.save(
    startCard(ready, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, cards.context()),
  );
  const taskId = card.tasks[0]?.id ?? '';
  return { ...app, card, taskId };
}

describe(TaskSession.name, () => {
  it('stores each line and pushes its readable entries to live viewers', () => {
    const { session, card, taskId, log, feed } = runningApp();
    session.record(card.id, taskId, '{"type":"system","subtype":"init","model":"m"}');
    expect(log.lines).toHaveLength(1);
    expect(feed.published.at(-1)).toMatchObject({
      cardId: card.id,
      item: { type: 'session_lines', lines: [{ kind: 'init', taskId, at: '2026-11-13T10:00:00.000Z' }] },
    });
  });

  it('stores a line with nothing readable in it without pushing anything', () => {
    const { session, card, taskId, feed } = runningApp();
    const before = feed.published.length;
    session.record(card.id, taskId, '{"type":"assistant","message":{"content":[]}}');
    expect(feed.published).toHaveLength(before);
  });

  it('finishes the task from its last result and sends the card to review', async () => {
    const { session, card, taskId, store } = runningApp();
    session.record(card.id, taskId, result(HANDOFF));
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.column).toBe('needs_review');
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ status: 'done', handoffNote: { done: 'A' } });
  });

  it('fails finished work that leaves the card over its cost limit, counting every session', async () => {
    const { session, card, taskId, store } = runningApp();
    const costing = (usd: number) =>
      JSON.stringify({ type: 'result', result: HANDOFF, is_error: false, total_cost_usd: usd });
    session.record(card.id, taskId, costing(3));
    session.record(card.id, taskId, costing(2.5));
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.column).toBe('needs_review');
    expect(store.get(card.id)?.tasks[0]).toMatchObject({
      status: 'failed',
      failure: { kind: 'cost_limit', costUsd: 5.5, limitUsd: 5 },
    });
  });

  it('fails a run that cost more than its agent’s task cost limit as set when it ends', async () => {
    const { session, card, taskId, store, agents } = runningApp();
    const costing = JSON.stringify({ type: 'result', result: HANDOFF, is_error: false, total_cost_usd: 2 });
    session.record(card.id, taskId, costing);
    agents.taskCost.set('builder', 1.5);
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.tasks[0]).toMatchObject({
      status: 'failed',
      failure: { kind: 'task_cost_limit', costUsd: 2, limitUsd: 1.5 },
    });
  });

  it('fails the task when the session ended without a result', async () => {
    const { session, card, taskId, store } = runningApp();
    await session.finish(card.id, taskId, { code: 143 }, 40);
    expect(store.get(card.id)?.tasks[0]).toMatchObject({
      status: 'failed',
      failure: { kind: 'session_error', exitCode: 143 },
    });
  });

  it('gives the runner a listener that records lines and then finishes', async () => {
    const { session, card, taskId, store, log } = runningApp();
    const listener = session.listener(card.id, taskId, 40);
    listener.onLine(result(HANDOFF));
    listener.onExit({ code: 0 });
    await settle();
    expect(log.lines).toHaveLength(1);
    expect(store.get(card.id)?.column).toBe('needs_review');
  });
});

describe('TaskSession limits and settling', () => {
  it('fails the task at the turn limit it ran with', async () => {
    const { session, card, taskId, store } = runningApp();
    const listener = session.listener(card.id, taskId, 40);
    listener.onLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, num_turns: 41 }));
    listener.onExit({ code: 1 });
    await settle();
    expect(store.get(card.id)?.tasks[0]?.failure).toEqual({ kind: 'turn_limit', turns: 41, limit: 40 });
  });

  it('tells its listeners each time a task finishes or fails', async () => {
    const { session, card, taskId } = runningApp();
    let settled = 0;
    session.onTaskSettled(() => (settled += 1));
    await session.finish(card.id, taskId, { code: null, timedOut: { elapsedMs: 2, limitMs: 1 } }, 40);
    expect(settled).toBe(1);
  });
});

describe('TaskSession in a chain', () => {
  function chainApp() {
    const app = fakeApp();
    const { cards } = app;
    const tasks = [
      { agent: 'builder', title: 'Build' },
      { agent: 'reviewer', title: 'Review' },
    ];
    const created = cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, cards.context()),
    );
    const ready = cards.save(moveCardToReady(created, cards.context()));
    const card = cards.save(
      startCard(ready, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, cards.context()),
    );
    return { ...app, card, taskId: card.tasks[0]?.id ?? '' };
  }

  it('starts the next task and tells its listeners, which launch it', async () => {
    const { session, card, taskId, store } = chainApp();
    const started: string[] = [];
    session.onTaskStarted((_card, task) => started.push(task.agent));
    session.record(card.id, taskId, result(HANDOFF));
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.tasks.map((t) => t.status)).toEqual(['done', 'running']);
    expect(store.get(card.id)?.tasks[1]).toMatchObject({ worktreePath: `/wt/${String(card.tasks[1]?.id)}` });
    expect(started).toEqual(['reviewer']);
  });

  it('asks the agent to fix plan edits the board cannot read, in its own session, then fails it the second time', async () => {
    const { session, card, taskId, store, agents, runner } = chainApp();
    agents.failList = true;
    const settled: string[] = [];
    session.onTaskSettled(() => settled.push('settled'));
    session.record(card.id, taskId, result(`${HANDOFF}\n## Plan edits\n- add builder: More. Reason: x`));
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ status: 'running', fixAsked: true });
    expect(settled).toEqual([]);
    await settle();
    expect(runner.started.at(-1)?.spec).toMatchObject({ taskId, sessionId: 's', resume: true });
    expect(runner.started.at(-1)?.spec.prompt).toContain('The board could not read your plan edits');
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(settled).toEqual(['settled']);
    expect(store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'plan_edit_invalid',
      message: 'There is no agent "builder"',
    });
  });
});

describe('TaskSession.fail', () => {
  it('fails the running task with the message and sends the card to review', async () => {
    const { session, card, store } = runningApp();
    await session.fail(card.id, 'Could not start the task');
    expect(store.get(card.id)?.column).toBe('needs_review');
    expect(store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: 'Could not start the task',
    });
  });
});

/** A running card in a project whose check is `npm run test:e2e`, its task's branch one commit ahead. */
function checkedApp() {
  const made = createProject({ name: 'shop', description: '', folder: '/r' }, fakeApp().cards.context()).project;
  const check = { command: 'npm run test:e2e', timeoutMinutes: 15 };
  const project = setProjectCheck(made, check, fakeApp().cards.context()).project;
  const app = runningApp(project.id);
  app.projectStore.projects.set(project.id, project);
  app.workspaces.branchCommits = ['abc1234 Add the join screen'];
  app.session.record(app.card.id, app.taskId, result(HANDOFF));
  return app;
}

describe(`${TaskSession.name} with a project check`, () => {
  it('runs the check in the worktree before the task finishes, and records it', async () => {
    const { session, card, taskId, store, checkRunner } = checkedApp();
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(checkRunner.specs).toEqual([
      { worktreePath: '/wt', command: 'npm run test:e2e', timeoutMs: 900_000, env: {} },
    ]);
    const types = store.history(card.id).map((e) => e.type);
    expect(types.slice(-4)).toEqual(['task.check_started', 'task.check_ran', 'task.finished', 'card.review_requested']);
    expect(store.get(card.id)?.tasks[0]?.handoffNote?.blocking).toBeUndefined();
  });

  it('stops the card on blocking findings when the check fails', async () => {
    const { session, card, taskId, store, checkRunner } = checkedApp();
    checkRunner.result = { passed: false, exitCode: 1, durationMs: 5000, output: '1 failed' };
    await session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.column).toBe('needs_review');
    expect(store.history(card.id).at(-1)).toMatchObject({ reason: { kind: 'blocking_findings', taskId } });
  });

  it('runs no check for a task that committed nothing, or one that does not finish', async () => {
    const quiet = checkedApp();
    quiet.workspaces.branchCommits = [];
    await quiet.session.finish(quiet.card.id, quiet.taskId, { code: 0 }, 40);
    expect(quiet.checkRunner.specs).toHaveLength(0);
    const broken = checkedApp();
    broken.session.record(broken.card.id, broken.taskId, result('## Done\nonly'));
    await broken.session.finish(broken.card.id, broken.taskId, { code: 0 }, 40);
    expect(broken.checkRunner.specs).toHaveLength(0);
    expect(broken.store.get(broken.card.id)?.tasks[0]).toMatchObject({ status: 'running', fixAsked: true });
  });

  it('drops the result of a check whose task was stopped while it ran', async () => {
    const { session, card, taskId, store, checkRunner, cards } = checkedApp();
    checkRunner.hold = true;
    const finishing = session.finish(card.id, taskId, { code: 0 }, 40);
    await settle();
    cards.save(killTask(cards.load(card.id), cards.context()));
    checkRunner.release();
    await finishing;
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'stopped_by_user' } });
    expect(store.history(card.id).map((e) => e.type)).not.toContain('task.check_ran');
  });
});
