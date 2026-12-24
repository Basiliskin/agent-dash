import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import { fakeApp } from './fakes.test.js';
import { ProjectNotFoundError, StartRepo } from './projects.js';

const SHOP = { name: 'tiny-shop', description: 'A cart service.', folder: '/code/shop' };

function repoCard(app: ReturnType<typeof fakeApp>, repoPath: string, projectId?: string) {
  const change = createCard(
    {
      title: 'T',
      goal: 'G',
      work: { kind: 'repo', repoPath },
      ...(projectId === undefined ? {} : { projectId }),
      tasks: [{ agent: 'builder', title: 'T' }],
    },
    app.cards.context(),
  );
  app.store.save(change);
  return change.card;
}

describe('Projects', () => {
  it('makes a project, checking its name is free and its folder is a repo', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    expect(app.projects.get(made.id)).toEqual({
      id: made.id,
      ...SHOP,
      archived: false,
      issues: { on: true, chain: 'build' },
      toolServers: [],
      toolchains: [],
      buildPerTask: false,
      services: [],
      review: { steps: [], strictness: 'normal' },
      readyAtOnce: [],
    });
    expect(app.projectStore.events.map((e) => e.type)).toEqual(['project.created']);
    await expect(app.projects.create({ ...SHOP, name: 'TINY-SHOP' })).rejects.toThrow(
      'A project named tiny-shop already exists',
    );
    app.repos.problems.set('/nope', 'Not a git repository');
    await expect(app.projects.create({ ...SHOP, name: 'other', folder: '/nope' })).rejects.toThrow(
      'Not a git repository',
    );
    await expect(app.projects.create({ ...SHOP, name: 'other', folder: ' ' })).rejects.toThrow('needs a folder');
  });

  it('edits a project, keeping its own name and folder without checking them again', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    app.repos.problems.set('/code/shop', 'gone');
    const edited = await app.projects.edit(made.id, { ...SHOP, description: 'Carts.' });
    expect(edited.description).toBe('Carts.');
    await app.projects.create({ ...SHOP, name: 'other', folder: '/code/other' });
    await expect(app.projects.edit(made.id, { ...SHOP, name: 'Other' })).rejects.toThrow('already exists');
    await expect(app.projects.edit('missing', SHOP)).rejects.toBeInstanceOf(ProjectNotFoundError);
  });

  it('finds a project by name, ignoring case, and says why a card cannot go to one', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    expect(app.projects.named('TINY-shop').id).toBe(made.id);
    expect(() => app.projects.named('nope')).toThrow('No project named nope');
    expect(app.projects.problemWith('tiny-shop')).toBeUndefined();
    expect(app.projects.problemWith('nope')).toBe('No project named nope');
    app.projects.archive(made.id, true);
    expect(app.projects.problemWith('tiny-shop')).toBe('Project tiny-shop is archived');
  });

  it('gives an active project whose folder is a repo, and records a change made elsewhere', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    expect(await app.projects.activeRepo(made.id)).toEqual(made);
    app.repos.problems.set('/code/shop', 'gone');
    await expect(app.projects.activeRepo(made.id)).rejects.toThrow('gone');
    app.projects.archive(made.id, true);
    await expect(app.projects.activeRepo(made.id)).rejects.toThrow('Project tiny-shop is archived');
    const event = { id: 'e', type: 'project.restored', at: 'T', projectId: made.id, actor: { kind: 'user' } } as const;
    app.projects.record({ project: made, event });
    expect(app.projectStore.events.at(-1)).toBe(event);
  });

  it('archives and restores a project', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    expect(app.projects.archive(made.id, true).archived).toBe(true);
    expect(app.projects.archive(made.id, false).archived).toBe(false);
  });

  it('counts each project’s cards and its open ones', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    repoCard(app, SHOP.folder, made.id);
    const done = repoCard(app, SHOP.folder, made.id);
    app.store.cards.set(done.id, { ...done, column: 'done' });
    const gone = repoCard(app, SHOP.folder, made.id);
    app.store.cards.set(gone.id, { ...gone, column: 'done', away: { kind: 'deleted', at: 'T' } });
    repoCard(app, '/elsewhere');
    expect(app.projects.views()).toEqual([
      {
        id: made.id,
        ...SHOP,
        archived: false,
        issues: { on: true, chain: 'build' },
        toolServers: [],
        toolchains: [],
        buildPerTask: false,
        services: [],
        review: { steps: [], strictness: 'normal' },
        readyAtOnce: [],
        cards: 2,
        openCards: 1,
      },
    ]);
  });

  describe('placeFor', () => {
    it('gives repo work the project’s folder, and general work only the project', async () => {
      const app = fakeApp();
      const made = await app.projects.create(SHOP);
      expect(app.projects.placeFor({ kind: 'repo', repoPath: '/ignored' }, made.id)).toEqual({
        work: { kind: 'repo', repoPath: '/code/shop' },
        projectId: made.id,
      });
      expect(app.projects.placeFor({ kind: 'general' }, made.id)).toEqual({
        work: { kind: 'general' },
        projectId: made.id,
      });
    });

    it('puts repo work with no project in the project for its folder, if there is one', async () => {
      const app = fakeApp();
      const made = await app.projects.create(SHOP);
      expect(app.projects.placeFor({ kind: 'repo', repoPath: '/code/shop' }, undefined).projectId).toBe(made.id);
      expect(app.projects.placeFor({ kind: 'repo', repoPath: '/other' }, undefined)).toEqual({
        work: { kind: 'repo', repoPath: '/other' },
      });
      expect(app.projects.placeFor({ kind: 'general' }, undefined)).toEqual({ work: { kind: 'general' } });
    });

    it('refuses an archived or unknown project', async () => {
      const app = fakeApp();
      const made = await app.projects.create(SHOP);
      app.projects.archive(made.id, true);
      expect(() => app.projects.placeFor({ kind: 'general' }, made.id)).toThrow('Project tiny-shop is archived');
      expect(() => app.projects.placeFor({ kind: 'general' }, 'missing')).toThrow(ProjectNotFoundError);
    });
  });

  describe('ensureProjects', () => {
    it('makes the first project from the start repo, made by the server, and only once', () => {
      const app = fakeApp();
      app.projects.ensureProjects('/code/agent-dash/');
      app.projects.ensureProjects('/code/other');
      expect(app.projectStore.list()).toMatchObject([{ name: 'agent-dash', folder: '/code/agent-dash/' }]);
      expect(app.projectStore.events[0]?.actor).toEqual({ kind: 'server' });
    });

    it('puts older repo cards in the project for their folder, making one with a free name when missing', async () => {
      const app = fakeApp();
      const shop = await app.projects.create({ ...SHOP, name: 'repo' });
      const inShop = repoCard(app, SHOP.folder);
      const elsewhere = repoCard(app, '/srv/repo');
      const placed = repoCard(app, SHOP.folder, shop.id);
      app.projects.ensureProjects('/start');
      const other = app.projectStore.list().find((p) => p.folder === '/srv/repo');
      expect(other?.name).toBe('repo-2');
      expect(app.store.cards.get(inShop.id)?.projectId).toBe(shop.id);
      expect(app.store.cards.get(elsewhere.id)?.projectId).toBe(other?.id);
      expect(app.store.cards.get(placed.id)?.projectId).toBe(shop.id);
      expect(app.store.events.filter((e) => e.type === 'card.project_assigned')).toHaveLength(2);
    });

    it('puts an older general card from an issue in the start repo’s project, and leaves other general cards out', () => {
      const app = fakeApp();
      const general = (issue: boolean) => {
        const change = createCard(
          {
            title: 'T',
            goal: 'G',
            work: { kind: 'general' },
            ...(issue ? { issue: { number: 1, url: 'https://github.com/o/r/issues/1' } } : {}),
            tasks: [{ agent: 'builder', title: 'T' }],
          },
          app.cards.context(),
        );
        app.store.save(change);
        return change.card.id;
      };
      const fromIssue = general(true);
      const plain = general(false);
      app.projects.ensureProjects('/start');
      expect(app.store.cards.get(fromIssue)?.projectId).toBe(app.projectStore.list()[0]?.id);
      expect(app.store.cards.get(plain)?.projectId).toBeUndefined();
    });

    it(`runs when the server starts, for the ${StartRepo.name} it was started with`, () => {
      const app = fakeApp();
      app.projects.onModuleInit();
      expect(app.projectStore.list()).toMatchObject([{ name: 'repo', folder: '/repo' }]);
    });

    it('names a project for the root folder "project"', () => {
      const app = fakeApp();
      app.projects.ensureProjects('/');
      expect(app.projectStore.list()[0]?.name).toBe('project');
    });
  });
});
