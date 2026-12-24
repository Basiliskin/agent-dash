import { describe, expect, it } from 'vitest';
import { createCard, type EventContext } from '../../domain/card.js';
import {
  archiveProject,
  assignProject,
  createProject,
  editProject,
  setProjectCheck,
  setProjectColor,
  setProjectLimit,
  setProjectIssues,
  setProjectReadyAtOnce,
  setProjectReview,
  setProjectToolServers,
  setProjectServices,
  setProjectToolchains,
} from '../../domain/project.js';
import { openDatabase } from './database.js';
import { SqliteCardStore } from './sqlite-card-store.js';
import { SqliteProjectStore } from './sqlite-project-store.js';

function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}-${String(Math.random())}` };
}

const SHOP = { name: 'shop', description: 'Carts.', folder: '/code/shop' };

describe(SqliteProjectStore.name, () => {
  it('keeps a project’s review steps and strictness, Normal with no steps by default', () => {
    const store = new SqliteProjectStore(openDatabase(':memory:'));
    const made = createProject(SHOP, context());
    store.save(made);
    expect(store.get(made.project.id)?.review).toEqual({ steps: [], strictness: 'normal' });
    const review = { steps: [{ agent: 'reviewer', strictness: 'strict' as const }], strictness: 'light' as const };
    store.save(setProjectReview(made.project, review, new Set(['reviewer']), context()));
    expect(store.get(made.project.id)?.review).toEqual(review);
    expect(store.history(made.project.id).at(-1)).toMatchObject({ type: 'project.review_set', review });
  });

  it('keeps a project’s check, none by default, and forgets it once taken off', () => {
    const store = new SqliteProjectStore(openDatabase(':memory:'));
    const made = createProject(SHOP, context());
    store.save(made);
    expect(store.get(made.project.id)?.check).toBeUndefined();
    const check = { command: 'npm run test:e2e', timeoutMinutes: 20 };
    const set = setProjectCheck(made.project, check, context());
    store.save(set);
    expect(store.get(made.project.id)?.check).toEqual(check);
    expect(store.history(made.project.id).at(-1)).toMatchObject({ type: 'project.check_set', check });
    store.save(setProjectCheck(set.project, undefined, context()));
    expect(store.get(made.project.id)?.check).toBeUndefined();
  });

  it('keeps which kinds of new card a project moves to Ready at once, none by default', () => {
    const store = new SqliteProjectStore(openDatabase(':memory:'));
    const made = createProject(SHOP, context());
    store.save(made);
    expect(store.get(made.project.id)?.readyAtOnce).toEqual([]);
    store.save(setProjectReadyAtOnce(made.project, ['own', 'issue'], context()));
    expect(store.get(made.project.id)?.readyAtOnce).toEqual(['own', 'issue']);
    expect(store.history(made.project.id).at(-1)).toMatchObject({
      type: 'project.ready_at_once_set',
      readyAtOnce: ['own', 'issue'],
    });
  });

  it('keeps projects in the order they were made, with each change and its event', () => {
    const store = new SqliteProjectStore(openDatabase(':memory:'));
    const made = createProject(SHOP, context());
    store.save(made);
    store.save(createProject({ ...SHOP, name: 'other' }, context()));
    const edited = editProject(made.project, { ...SHOP, description: '' }, context());
    store.save(edited);
    store.save(archiveProject(edited.project, true, context()));
    const issued = setProjectIssues({ ...edited.project, archived: true }, { on: false, chain: 'checker' }, context());
    store.save(issued);
    const ticked = setProjectToolServers(issued.project, ['db'], ['db'], context());
    store.save(ticked);
    const colored = setProjectColor(ticked.project, '#db2777', context());
    store.save(colored);
    expect(store.get(made.project.id)?.color).toBe('#db2777');
    const back = setProjectColor(colored.project, undefined, context());
    store.save(back);
    const limited = setProjectLimit(back.project, 2, context());
    store.save(limited);
    expect(store.get(made.project.id)?.limit).toBe(2);
    store.save(setProjectLimit(limited.project, undefined, context()));

    expect(store.get(made.project.id)).toEqual({
      ...edited.project,
      archived: true,
      issues: { on: false, chain: 'checker' },
      toolServers: ['db'],
    });
    expect(store.get('missing')).toBeUndefined();
    expect(store.list().map((p) => p.name)).toEqual(['shop', 'other']);
    expect(store.history(made.project.id).map((e) => e.type)).toEqual([
      'project.created',
      'project.edited',
      'project.archived',
      'project.issues_set',
      'project.tool_servers_set',
      'project.color_set',
      'project.color_set',
      'project.limit_set',
      'project.limit_set',
    ]);
  });

  it('keeps the toolchains a project turned on and its build folder choice, with their event', () => {
    const store = new SqliteProjectStore(openDatabase(':memory:'));
    const made = createProject(SHOP, context());
    store.save(made);
    expect(store.get(made.project.id)).toMatchObject({ toolchains: [], buildPerTask: false });
    store.save(setProjectToolchains(made.project, { toolchains: ['rust'], buildPerTask: true }, ['rust'], context()));
    expect(store.get(made.project.id)).toMatchObject({ toolchains: ['rust'], buildPerTask: true });
    expect(store.history(made.project.id).at(-1)).toMatchObject({
      type: 'project.toolchains_set',
      toolchains: ['rust'],
      buildPerTask: true,
    });
  });

  it('keeps the services a project ticked, with their event, and none for a project saved before them', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteProjectStore(db);
    const made = createProject(SHOP, context());
    store.save(setProjectServices(made.project, ['mysql'], ['mysql'], context()));
    expect(store.get(made.project.id)?.services).toEqual(['mysql']);
    expect(store.history(made.project.id)).toMatchObject([{ type: 'project.services_set', services: ['mysql'] }]);
    db.exec("INSERT INTO projects (id, name, description, folder, created_seq) VALUES ('old', 'old', '', '/old', 9)");
    expect(store.get('old')?.services).toEqual([]);
  });

  it('keeps the Jira project a project follows, and forgets it once it follows GitHub again', () => {
    const store = new SqliteProjectStore(openDatabase(':memory:'));
    const made = createProject({ name: 'shop', description: '', folder: '/code/shop' }, context());
    store.save(made);
    const jira = { site: 'acme.atlassian.net', key: 'SHOP' };
    const followed = setProjectIssues(made.project, { on: true, chain: 'build', jira }, context());
    store.save(followed);
    expect(store.get(made.project.id)?.issues).toEqual({ on: true, chain: 'build', jira });
    store.save(setProjectIssues(followed.project, { on: true, chain: 'build' }, context()));
    expect(store.get(made.project.id)?.issues).toEqual({ on: true, chain: 'build' });
  });

  it('writes a card’s project with the card, beside the card’s own events', () => {
    const db = openDatabase(':memory:');
    const cards = new SqliteCardStore(db);
    const change = createCard(
      { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
      context(),
    );
    cards.save(change);
    expect(cards.get(change.card.id)?.projectId).toBeUndefined();
    cards.save(assignProject(change.card, 'p1', context()));
    expect(cards.get(change.card.id)?.projectId).toBe('p1');
    expect(cards.history(change.card.id).map((e) => e.type)).toEqual(['card.created', 'card.project_assigned']);
  });
});
