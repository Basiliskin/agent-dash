import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import {
  ArchiveProjectCommand,
  ArchiveProjectHandler,
  CreateProjectCommand,
  CreateProjectHandler,
  EditProjectCommand,
  EditProjectHandler,
  GetProjectsHandler,
  GetProjectsQuery,
  SetProjectIssuesCommand,
  SetProjectIssuesHandler,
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
});
