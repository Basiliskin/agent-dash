import { describe, expect, it } from 'vitest';
import type { BranchFacts } from '../domain/branches.js';
import { createCard, type Card } from '../domain/card.js';
import { TaskBranches, type TaskBranchesRead } from './branches/ports.js';
import { fakeApp } from './fakes.test.js';
import {
  DeleteProjectBranchesCommand,
  DeleteProjectBranchesHandler,
  GetProjectBranchesHandler,
  GetProjectBranchesQuery,
  ProjectBranches,
} from './project-branches.js';

const facts = (name: string, extra: Partial<BranchFacts> = {}): BranchFacts => ({
  name,
  sha: `sha-${name}`,
  lastCommitAt: '2026-11-15T10:00:00Z',
  checkedOut: false,
  ahead: 1,
  inBase: false,
  onOrigin: false,
  containedBy: [],
  ...extra,
});

/** Branches in memory; deleting one named in `refuse` fails as git would. */
class FakeTaskBranches extends TaskBranches {
  branches: BranchFacts[] = [];
  readonly refuse = new Set<string>();
  readonly deleted: string[] = [];
  read(): Promise<TaskBranchesRead> {
    return Promise.resolve({ base: 'main', branches: this.branches, branchesBytes: 2048, gitBytes: 2_500_000 });
  }
  delete(_repo: string, name: string): Promise<void> {
    if (this.refuse.has(name)) return Promise.reject(new Error(`Could not delete ${name}: checked out`));
    this.deleted.push(name);
    this.branches = this.branches.filter((b) => b.name !== name);
    return Promise.resolve();
  }
}

async function setup() {
  const app = fakeApp();
  const git = new FakeTaskBranches();
  const branches = new ProjectBranches(app.projects, app.cards, git);
  const project = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
  const own = createCard(
    {
      title: 'Add cart',
      goal: 'G',
      work: { kind: 'repo', repoPath: '/code/shop' },
      tasks: [{ agent: 'builder', title: 'Build' }],
    },
    app.cards.context(),
  ).card;
  const running: Card = { ...own, column: 'running', tasks: own.tasks.map((t) => ({ ...t, branch: 'task/open' })) };
  app.store.cards.set(running.id, running);
  git.branches = [facts('task/safe', { ahead: 0 }), facts('task/check'), facts('task/open')];
  return { app, git, branches, project };
}

describe('ProjectBranches', () => {
  it('lists the project’s branches with their status and what they take', async () => {
    const { branches, project } = await setup();
    const view = await new GetProjectBranchesHandler(branches).execute(new GetProjectBranchesQuery(project.id));
    expect(view).toMatchObject({ projectId: project.id, base: 'main', branchesBytes: 2048, gitBytes: 2_500_000 });
    expect(view.branches.map((b) => [b.name, b.status])).toEqual([
      ['task/safe', 'safe'],
      ['task/check', 'check'],
      ['task/open', 'keep'],
    ]);
    expect(view.branches[2]).toMatchObject({ card: { title: 'Add cart', column: 'running' }, agent: 'builder' });
  });

  it('refuses an archived project and a folder that is no longer a git repo', async () => {
    const { app, branches, project } = await setup();
    app.repos.problems.set('/code/shop', '/code/shop is not a git repository');
    await expect(branches.view(project.id)).rejects.toThrow('/code/shop is not a git repository');
    app.projects.archive(project.id, true);
    await expect(branches.view(project.id)).rejects.toThrow('Project shop is archived');
  });

  it('deletes safe branches and records each with its tip in one project event', async () => {
    const { app, git, branches, project } = await setup();
    const handler = new DeleteProjectBranchesHandler(branches);
    const done = await handler.execute(new DeleteProjectBranchesCommand(project.id, ['task/safe', 'task/safe'], false));
    expect(done).toEqual({ deleted: [{ name: 'task/safe', sha: 'sha-task/safe' }] });
    expect(git.deleted).toEqual(['task/safe']);
    expect(app.projectStore.events.at(-1)).toMatchObject({
      type: 'project.branches_deleted',
      projectId: project.id,
      actor: { kind: 'user' },
      branches: [{ name: 'task/safe', sha: 'sha-task/safe' }],
    });
    expect(app.projects.get(project.id)).toEqual(project);
  });

  it('checks again before deleting: a kept branch is refused, a check-first one needs a confirm', async () => {
    const { app, git, branches, project } = await setup();
    await expect(branches.delete(project.id, ['task/safe', 'task/open'], true)).rejects.toThrow('task/open is kept');
    await expect(branches.delete(project.id, ['task/check'], false)).rejects.toThrow('needs a confirm');
    expect(git.deleted).toEqual([]);
    expect(app.projectStore.events.map((e) => e.type)).toEqual(['project.created']);
    expect(await branches.delete(project.id, ['task/check'], true)).toEqual({
      deleted: [{ name: 'task/check', sha: 'sha-task/check' }],
    });
  });

  it('records the branches deleted before git refused one, then says why', async () => {
    const { app, git, branches, project } = await setup();
    git.refuse.add('task/check');
    await expect(branches.delete(project.id, ['task/safe', 'task/check'], true)).rejects.toThrow(
      'Could not delete task/check: checked out',
    );
    expect(app.projectStore.events.at(-1)).toMatchObject({ branches: [{ name: 'task/safe' }] });

    git.refuse.add('task/safe');
    git.branches = [facts('task/safe', { ahead: 0 })];
    await expect(branches.delete(project.id, ['task/safe'], false)).rejects.toThrow('Could not delete task/safe');
    expect(app.projectStore.events.filter((e) => e.type === 'project.branches_deleted')).toHaveLength(1);
  });

  it('says git could not delete a branch when what it threw is not an error', async () => {
    const { git, branches, project } = await setup();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the case under test
    git.delete = () => Promise.reject('odd');
    await expect(branches.delete(project.id, ['task/safe'], false)).rejects.toThrow('git could not delete it');
  });
});
