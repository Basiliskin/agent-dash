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
} from './project-commands.js';

const SHOP = { name: 'tiny-shop', description: '', folder: '/code/shop' };

describe('project commands', () => {
  it('make, edit, archive and list projects, each answering with the project as the board shows it', async () => {
    const app = fakeApp();
    const made = await new CreateProjectHandler(app.projects).execute(new CreateProjectCommand(SHOP));
    expect(made).toEqual({ id: made.id, ...SHOP, archived: false, cards: 0, openCards: 0 });
    const edited = await new EditProjectHandler(app.projects).execute(
      new EditProjectCommand(made.id, { ...SHOP, description: 'Carts.' }),
    );
    expect(edited.description).toBe('Carts.');
    const archived = await new ArchiveProjectHandler(app.projects).execute(new ArchiveProjectCommand(made.id, true));
    expect(archived.archived).toBe(true);
    expect(new GetProjectsQuery()).toBeInstanceOf(GetProjectsQuery);
    expect(await new GetProjectsHandler(app.projects).execute()).toEqual([archived]);
  });
});
