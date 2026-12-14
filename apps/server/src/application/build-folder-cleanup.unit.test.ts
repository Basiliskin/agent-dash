import { describe, expect, it } from 'vitest';
import type { ProjectBuildFolderCleaned } from '@agent-board/events';
import { nextTask, type Card } from '../domain/card.js';
import { generalRunningCard, reviewCard, runningCard } from '../domain/fixtures.test.js';
import { workedTask } from '../domain/review.js';
import { BuildFolderCleanup } from './build-folder-cleanup.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import type { Toolchain } from './toolchain-ports.js';

const RUST: Toolchain = {
  name: 'rust',
  read: [],
  write: [],
  websites: [],
  env: {},
  buildFolder: { variable: 'CARGO_TARGET_DIR', shared: '/home/me/.cache/cargo-target', perTask: 'target' },
};

/**
 * A card waiting in Needs review, its one task's worktree at `/wt/t`, in a project with the rust toolchain, building
 * in the shared folder by default.
 */
async function rustCard(app: FakeApp, buildPerTask = false): Promise<Card & { projectId: string }> {
  app.toolchains.files = [{ name: 'rust', toolchain: RUST }];
  const project = await app.projects.create({ name: 'rentbook', description: '', folder: '/repo' });
  app.projects.setToolchains(project.id, { toolchains: ['rust'], buildPerTask }, ['rust']);
  const card = app.cards.save({ card: { ...reviewCard(), projectId: project.id }, events: [] });
  return { ...card, projectId: project.id };
}

/** Removes the card's worktrees, with nothing to remove, and waits for the cleanup that starts after. */
async function removeAndClean(app: FakeApp, card: Card): Promise<void> {
  await app.builds.aroundRemoval(card, () => Promise.resolve());
  await app.builds.whenOpen(card);
}

const cleanedEvents = (app: FakeApp): ProjectBuildFolderCleaned[] =>
  app.projectStore.events.filter((e): e is ProjectBuildFolderCleaned => e.type === 'project.build_folder_cleaned');

describe(BuildFolderCleanup.name, () => {
  it("names the builds from the repo and the card's worktrees, deletes them, and records what went", async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    await removeAndClean(app, card);
    expect(app.buildFolders.read).toEqual(['/repo', '/wt/t']);
    expect(app.buildFolders.cleaned).toEqual([{ buildFolder: RUST.buildFolder, names: ['rent_core'] }]);
    expect(cleanedEvents(app)).toEqual([
      expect.objectContaining({
        projectId: card.projectId,
        toolchain: 'rust',
        folder: '/home/me/.cache/cargo-target',
        cardId: card.id,
        files: 3,
        bytes: 3000,
      }),
    ]);
  });

  it('reads no worktree for a task that never ran', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    const [ran] = card.tasks;
    if (!ran) throw new Error('the card has a task');
    const pending = Object.fromEntries(Object.entries(ran).filter(([key]) => key !== 'worktreePath')) as typeof ran;
    await removeAndClean(app, { ...card, tasks: [ran, { ...pending, id: 'pending' }] });
    expect(app.buildFolders.read).toEqual(['/repo', '/wt/t']);
  });

  it('reads the names before the worktrees go', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    const order: string[] = [];
    await app.builds.aroundRemoval(card, () => {
      order.push(`removed after ${String(app.buildFolders.read.length)} reads`);
      return Promise.resolve();
    });
    expect(order).toEqual(['removed after 2 reads']);
  });

  it('names from the checkouts it can read, and leaves the folder when it can read none', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    app.buildFolders.unreadable.add('/wt/t');
    await removeAndClean(app, card);
    expect(app.buildFolders.cleaned).toHaveLength(1);
    app.buildFolders.unreadable.add('/repo');
    await removeAndClean(app, card);
    expect(app.buildFolders.cleaned).toHaveLength(1);
  });

  it('records what went before a delete failed, with why', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    app.buildFolders.result = { files: 2, bytes: 20, error: 'EACCES' };
    await removeAndClean(app, card);
    expect(cleanedEvents(app)[0]).toMatchObject({ files: 2, error: 'EACCES' });
  });

  it('records nothing when nothing went, the build tool is not known, or the delete failed', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    app.buildFolders.result = { files: 0, bytes: 0 };
    await removeAndClean(app, card);
    app.buildFolders.names = undefined;
    await removeAndClean(app, card);
    app.buildFolders.names = ['rent_core'];
    app.buildFolders.fail = true;
    await removeAndClean(app, card);
    expect(cleanedEvents(app)).toEqual([]);
  });

  it('skips a project with a task running, and cleans at its next chance', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    const other = app.cards.save({ card: { ...runningCard(), id: 'other', projectId: card.projectId }, events: [] });
    await removeAndClean(app, card);
    expect(app.buildFolders.cleaned).toEqual([]);
    app.cards.save({ card: { ...other, tasks: other.tasks.map((t) => ({ ...t, status: 'done' })) }, events: [] });
    await removeAndClean(app, card);
    expect(app.buildFolders.cleaned).toHaveLength(1);
  });

  it('leaves a project that builds per task, has no toolchains, or whose toolchains cannot be read', async () => {
    const perTask = fakeApp();
    await removeAndClean(perTask, await rustCard(perTask, true));
    const none = fakeApp();
    const project = await none.projects.create({ name: 'shop', description: '', folder: '/repo' });
    await removeAndClean(none, { ...reviewCard(), projectId: project.id });
    const broken = fakeApp();
    const card = await rustCard(broken);
    broken.toolchains.files = [{ name: 'rust', problem: 'it is not JSON' }];
    await removeAndClean(broken, card);
    const unlisted = fakeApp();
    const listed = await rustCard(unlisted);
    unlisted.toolchains.list = () => Promise.reject(new Error('toolchains/ is gone'));
    await removeAndClean(unlisted, listed);
    for (const app of [perTask, none, broken, unlisted]) expect(app.buildFolders.read).toEqual([]);
  });

  it('leaves general work, cards with no project, and projects gone from the store', async () => {
    const app = fakeApp();
    await removeAndClean(app, { ...generalRunningCard(), projectId: 'p' });
    await removeAndClean(app, reviewCard());
    await removeAndClean(app, { ...reviewCard(), projectId: 'gone' });
    expect(app.buildFolders.read).toEqual([]);
  });

  it('never rejects, even when the record cannot be saved', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    app.projectStore.save = () => {
      throw new Error('database is locked');
    };
    await expect(removeAndClean(app, card)).resolves.toBeUndefined();
  });

  it('records nothing for a project gone while it cleaned', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    app.buildFolders.hold = true;
    await app.builds.aroundRemoval(card, () => Promise.resolve());
    app.projectStore.projects.delete(card.projectId);
    app.buildFolders.release();
    await app.builds.whenOpen(card);
    expect(cleanedEvents(app)).toEqual([]);
  });

  it('cleans once at a time per project, and holds its tasks until done', async () => {
    const app = fakeApp();
    const card = await rustCard(app);
    app.buildFolders.hold = true;
    await app.builds.aroundRemoval(card, () => Promise.resolve());
    await app.builds.aroundRemoval(card, () => Promise.resolve());
    let open = false;
    const waiting = app.builds.whenOpen(card)?.then(() => (open = true));
    await settle();
    expect(open).toBe(false);
    expect(app.builds.whenOpen(reviewCard())).toBeUndefined();
    app.buildFolders.release();
    await waiting;
    expect(open).toBe(true);
    expect(app.buildFolders.cleaned).toHaveLength(1);
    expect(app.builds.whenOpen(card)).toBeUndefined();
  });
});

describe('a task started while its project is cleaned', () => {
  async function holding(app: FakeApp): Promise<Card> {
    const card = await rustCard(app);
    app.buildFolders.hold = true;
    await app.policy.removeWorktrees(card);
    return app.cards.save({ card: { ...runningCard(), id: 'next', projectId: card.projectId }, events: [] });
  }

  it('waits for the cleanup before setting up its worktree', async () => {
    const app = fakeApp();
    const running = await holding(app);
    const launching = app.launcher.launch(running, workedTask(running.tasks[0] ?? nextTask(running)));
    await settle();
    expect(app.workspaces.prepared).toEqual([]);
    app.buildFolders.release();
    await launching;
    expect(app.workspaces.prepared).toHaveLength(1);
  });

  it('waits for the cleanup before its session continues', async () => {
    const app = fakeApp();
    const running = await holding(app);
    const resuming = app.launcher.resume(running, workedTask(running.tasks[0] ?? nextTask(running)), 'Go on');
    await settle();
    expect(app.runner.started).toEqual([]);
    app.buildFolders.release();
    await resuming;
    expect(app.runner.started).toHaveLength(1);
  });
});
