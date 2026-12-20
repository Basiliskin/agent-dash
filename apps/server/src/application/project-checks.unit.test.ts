import { describe, expect, it } from 'vitest';
import { createCard, type Card, type Task } from '../domain/card.js';
import { fakeApp, type FakeApp } from './fakes.test.js';
import { CheckRunner, ProjectChecks, type CheckSpec } from './project-checks.js';

const E2E = { command: 'npm run test:e2e', timeoutMinutes: 2 };
const SPEC: CheckSpec = { worktreePath: '/wt/a', command: 'npm run test:e2e', timeoutMs: 1000, env: {} };

/** A repo card of a project with the e2e check, its only task working in `/wt/t1`, the branch one commit ahead. */
async function checkedCard(app: FakeApp, work: Card['work'] = { kind: 'repo', repoPath: '/repo' }) {
  const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
  app.projects.setCheck(project.id, E2E);
  app.workspaces.branchCommits = ['abc1234 Add the join screen'];
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const made = createCard({ title: 'T', goal: 'G', work, tasks, projectId: project.id }, app.cards.context()).card;
  const planned = made.tasks[0];
  if (planned === undefined) throw new Error('the card has a task');
  const task: Task = { ...planned, worktreePath: '/wt/t1', branch: 'task/t1' };
  const loose = createCard({ title: 'T', goal: 'G', work, tasks }, app.cards.context()).card;
  return { card: { ...made, tasks: [task] }, task, planned, loose: { ...loose, tasks: [task] }, projectId: project.id };
}

describe(ProjectChecks.name, () => {
  it('runs the project’s check for a repo task whose branch has commits its base lacks', async () => {
    const app = fakeApp();
    const { card, task } = await checkedCard(app);
    expect(app.checks.checkOf(card)).toEqual(E2E);
    expect(await app.checks.specFor(card, task)).toEqual({
      worktreePath: '/wt/t1',
      command: 'npm run test:e2e',
      timeoutMs: 120_000,
      env: {},
    });
    expect(app.workspaces.commitBases).toEqual([undefined]);
  });

  it('asks for the commits beyond the branch of the task before it', async () => {
    const app = fakeApp();
    const { card, task } = await checkedCard(app);
    const done: Task = { ...task, id: 'before', status: 'done', branch: 'task/before' };
    const next: Task = { ...task, id: 'next', status: 'running', branch: 'task/next' };
    expect(await app.checks.specFor({ ...card, tasks: [done, next] }, next)).toBeDefined();
    expect(app.workspaces.commitBases).toEqual(['task/before']);
  });

  it('runs none for a task with no commits of its own, no worktree, general work, or no check', async () => {
    const app = fakeApp();
    const { card, task, planned, loose, projectId } = await checkedCard(app);
    expect(await app.checks.specFor(card, planned)).toBeUndefined();
    app.workspaces.branchCommits = [];
    expect(await app.checks.specFor(card, task)).toBeUndefined();
    const general = await checkedCard(fakeApp(), { kind: 'general' });
    expect(app.checks.checkOf(general.card)).toBeUndefined();
    app.projects.setCheck(projectId, undefined);
    expect(app.checks.checkOf(card)).toBeUndefined();
    expect(app.checks.checkOf(loose)).toBeUndefined();
  });

  it('gives the check the variables of the project’s toolchains, and none when a toolchain cannot be read', async () => {
    const app = fakeApp();
    const { card, task, projectId } = await checkedCard(app);
    const java = { JAVA_HOME: '/opt/homebrew/opt/openjdk' };
    app.toolchains.files = [
      { name: 'firebase-web', toolchain: { name: 'firebase-web', read: [], write: [], websites: [], env: java } },
    ];
    app.projects.setToolchains(projectId, { toolchains: ['firebase-web'], buildPerTask: false }, ['firebase-web']);
    expect((await app.checks.specFor(card, task))?.env).toEqual(java);
    app.toolchains.files = [{ name: 'firebase-web', problem: 'it is not JSON' }];
    expect((await app.checks.specFor(card, task))?.env).toEqual({});
  });

  it('runs one check at a time, in the order they came', async () => {
    const app = fakeApp();
    app.checkRunner.hold = true;
    const first = app.checks.run({ ...SPEC, worktreePath: '/wt/a' });
    const second = app.checks.run({ ...SPEC, worktreePath: '/wt/b' });
    await Promise.resolve();
    expect(app.checkRunner.specs.map((s) => s.worktreePath)).toEqual(['/wt/a']);
    app.checkRunner.release();
    expect((await first).passed).toBe(true);
    await second;
    expect(app.checkRunner.specs.map((s) => s.worktreePath)).toEqual(['/wt/a', '/wt/b']);
  });

  it('counts a runner that throws as a failed check, and the next check still runs', async () => {
    const app = fakeApp();
    app.checkRunner.fail = true;
    expect(await app.checks.run(SPEC)).toEqual({
      command: 'npm run test:e2e',
      passed: false,
      exitCode: null,
      durationMs: 0,
      output: 'The check could not run: Error: sh failed',
    });
    app.checkRunner.fail = false;
    expect((await app.checks.run(SPEC)).passed).toBe(true);
    expect(CheckRunner.name).toBe('CheckRunner');
  });
});
