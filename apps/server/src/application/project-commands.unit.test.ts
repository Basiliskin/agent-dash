import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady } from '../domain/card.js';
import { fakeApp, settle } from './fakes.test.js';
import {
  ArchiveProjectCommand,
  ArchiveProjectHandler,
  CreateProjectCommand,
  CreateProjectHandler,
  EditProjectCommand,
  EditProjectHandler,
  GetProjectsHandler,
  GetProjectsQuery,
  SetProjectColorCommand,
  SetProjectColorHandler,
  SetProjectIssuesCommand,
  SetProjectIssuesHandler,
  SetProjectOneAtATimeCommand,
  SetProjectOneAtATimeHandler,
  SetProjectToolServersCommand,
  SetProjectToolServersHandler,
  GetToolServersHandler,
  GetToolServersQuery,
  GetToolchainsHandler,
  GetToolchainsQuery,
  SetProjectReviewCommand,
  SetProjectReviewHandler,
  SetProjectToolchainsCommand,
  SetProjectToolchainsHandler,
} from './project-commands.js';

const SHOP = { name: 'tiny-shop', description: '', folder: '/code/shop' };

describe('project commands', () => {
  it('make, edit, archive and list projects, each answering with the project as the board shows it', async () => {
    const app = fakeApp();
    const made = await new CreateProjectHandler(app.projects).execute(new CreateProjectCommand(SHOP));
    expect(made).toEqual({
      id: made.id,
      ...SHOP,
      archived: false,
      issues: { on: true, chain: 'build' },
      toolServers: [],
      toolchains: [],
      buildPerTask: false,
      review: { steps: [], strictness: 'normal' },
      oneAtATime: false,
      cards: 0,
      openCards: 0,
    });
    const edited = await new EditProjectHandler(app.projects).execute(
      new EditProjectCommand(made.id, { ...SHOP, description: 'Carts.' }),
    );
    expect(edited.description).toBe('Carts.');
    const archived = await new ArchiveProjectHandler(app.projects).execute(new ArchiveProjectCommand(made.id, true));
    expect(archived.archived).toBe(true);
    expect(new GetProjectsQuery()).toBeInstanceOf(GetProjectsQuery);
    expect(await new GetProjectsHandler(app.projects).execute()).toEqual([archived]);
  });

  it('turns one card at a time on, and off again starts the card it held back', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    const handler = new SetProjectOneAtATimeHandler(app.projects, app.scheduler);
    expect((await handler.execute(new SetProjectOneAtATimeCommand(made.id, true))).oneAtATime).toBe(true);
    const { cards } = app;
    const work = { kind: 'repo', repoPath: '/code/shop' } as const;
    const tasks = [{ agent: 'builder', title: 'Build' }];
    const ids = ['A', 'B'].map((title) => {
      const card = cards.save(createCard({ title, goal: 'G', work, tasks, projectId: made.id }, cards.context()));
      return cards.save(moveCardToReady(card, cards.context())).id;
    });
    app.scheduler.fill();
    await settle();
    expect(ids.map((id) => app.store.get(id)?.column)).toEqual(['running', 'ready']);

    expect((await handler.execute(new SetProjectOneAtATimeCommand(made.id, false))).oneAtATime).toBe(false);
    await settle();
    expect(ids.map((id) => app.store.get(id)?.column)).toEqual(['running', 'running']);
  });

  it('sets a project’s issue sync, refusing a chain that is neither a template nor an agent', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    const handler = new SetProjectIssuesHandler(app.projects, app.chains);
    const set = await handler.execute(new SetProjectIssuesCommand(made.id, { on: false, chain: ' reviewer ' }));
    expect(set.issues).toEqual({ on: false, chain: 'reviewer' });
    await expect(handler.execute(new SetProjectIssuesCommand(made.id, { on: true, chain: 'ghost' }))).rejects.toThrow(
      'ghost',
    );
    expect(app.projects.get(made.id).issues).toEqual({ on: false, chain: 'reviewer' });
  });

  it('ticks a project’s per-project tool servers, and lists every server for the picker', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    app.toolServers.files = [
      { name: 'db', problem: 'its header A needs B set', perProject: true },
      { name: 'playwright', problem: 'unreadable' },
    ];
    expect(new GetToolServersQuery()).toBeInstanceOf(GetToolServersQuery);
    expect(await new GetToolServersHandler(app.toolServers).execute()).toEqual([
      { name: 'db', perProject: true, problem: 'its header A needs B set' },
      { name: 'playwright', perProject: false, problem: 'unreadable' },
    ]);
    const handler = new SetProjectToolServersHandler(app.projects, app.toolServers);
    expect((await handler.execute(new SetProjectToolServersCommand(made.id, ['db']))).toolServers).toEqual(['db']);
    await expect(handler.execute(new SetProjectToolServersCommand(made.id, ['playwright']))).rejects.toThrow(
      'tools/playwright.json is not a per-project tool server',
    );
    expect(app.projects.get(made.id).toolServers).toEqual(['db']);
  });

  it('lists the toolchain files and turns a project’s toolchains on, refusing a name with no file', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    app.toolchains.files = [
      { name: 'rust', toolchain: { name: 'rust', read: [], write: [], websites: [], env: {} } },
      { name: 'broken', problem: 'it is not JSON' },
    ];
    expect(new GetToolchainsQuery()).toBeInstanceOf(GetToolchainsQuery);
    expect(await new GetToolchainsHandler(app.toolchains).execute()).toEqual([
      { name: 'rust' },
      { name: 'broken', problem: 'it is not JSON' },
    ]);
    const handler = new SetProjectToolchainsHandler(app.projects, app.toolchains);
    const set = await handler.execute(
      new SetProjectToolchainsCommand(made.id, { toolchains: ['rust'], buildPerTask: true }),
    );
    expect(set).toMatchObject({ toolchains: ['rust'], buildPerTask: true });
    await expect(
      handler.execute(new SetProjectToolchainsCommand(made.id, { toolchains: ['go'], buildPerTask: true })),
    ).rejects.toThrow('There is no toolchain file toolchains/go.json');
    expect(app.projects.get(made.id)).toMatchObject({ toolchains: ['rust'], buildPerTask: true });
  });

  it('sets a project’s review steps, refusing an agent whose folder does not say it reviews', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    app.agents.reviews.add('reviewer');
    const handler = new SetProjectReviewHandler(app.projects, app.agents);
    const review = { steps: [{ agent: 'reviewer' }], strictness: 'strict' as const };
    expect(await handler.execute(new SetProjectReviewCommand(made.id, review))).toMatchObject({ review });
    await expect(
      handler.execute(
        new SetProjectReviewCommand(made.id, { steps: [{ agent: 'investigator' }], strictness: 'normal' }),
      ),
    ).rejects.toThrow('investigator cannot be a review step');
    expect(app.projects.get(made.id).review).toEqual(review);
  });

  it('picks a project’s colour and goes back to the worked-out one', async () => {
    const app = fakeApp();
    const made = await app.projects.create(SHOP);
    const handler = new SetProjectColorHandler(app.projects);
    expect((await handler.execute(new SetProjectColorCommand(made.id, '#0D9488'))).color).toBe('#0d9488');
    expect((await handler.execute(new SetProjectColorCommand(made.id, undefined))).color).toBeUndefined();
    expect(() => handler.execute(new SetProjectColorCommand(made.id, 'teal'))).toThrow('#rrggbb');
  });
});
