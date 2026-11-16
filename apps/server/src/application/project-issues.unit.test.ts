import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { DeleteCardCommand, DeleteCardHandler } from './archive-card.js';
import { CARD_DELETED, IssueSources, ProjectIssues } from './project-issues.js';

const issue = { number: 7, title: 'Fix it', body: '', url: 'https://github.com/o/r/issues/7', labels: ['agent-board'] };

async function setup() {
  const app = fakeApp();
  const project = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
  const issues = new ProjectIssues(new IssueSources(app.issues, app.newCards, app.cards), project);
  return { app, project, issues };
}

describe(ProjectIssues.name, () => {
  it('makes the issue’s card in its project, with the default template, and shows how it stands', async () => {
    const { app, project, issues } = await setup();
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);
    expect(issues.view(project, 5)).toBeUndefined();

    await issues.tick(project, 60_000);

    const [card] = app.store.list();
    expect(card).toMatchObject({ projectId: project.id, issue: { number: 7 } });
    expect(card?.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(issues.view(project, 5)).toMatchObject({ project: 'shop', repo: 'owner/code/shop', everyMinutes: 5 });
  });

  it('makes no second card for an issue whose card was deleted, lists it as such, and stops following it', async () => {
    const { app, project, issues } = await setup();
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);
    await issues.tick(project, 60_000);
    const [card] = app.store.list();
    if (!card) throw new Error('no card');
    await new DeleteCardHandler(app.cards).execute(new DeleteCardCommand(card.id));

    app.issues.byFolder.set('/code/shop', [{ ...issue, title: 'Renamed' }]);
    await issues.tick(project, 0);

    expect(app.store.list()).toHaveLength(1);
    expect(app.store.get(card.id)?.title).toBe('Fix it');
    expect(issues.view(project, 5)).toMatchObject({
      problems: [{ number: 7, title: 'Renamed', problem: CARD_DELETED }],
      cards: [],
    });
  });

  it('shows nothing for a repo not on GitHub, nor for an archived project, which is not read', async () => {
    const { app, project, issues } = await setup();
    app.issues.offGitHub.add('/code/shop');
    await issues.tick(project, 60_000);
    expect(issues.view(project, 5)).toBeUndefined();

    app.issues.offGitHub.delete('/code/shop');
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);
    await issues.tick({ ...project, archived: true }, 60_000);
    expect(issues.view({ ...project, archived: true }, 5)).toBeUndefined();
    expect(app.store.list()).toEqual([]);
  });

  it('reads no issues while the project’s sync is off, and gives issue cards the project’s chain', async () => {
    const { app, project, issues } = await setup();
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);
    const off = { ...project, issues: { on: false, chain: 'build' } };
    await issues.tick(off, 60_000);
    expect(app.store.list()).toEqual([]);
    expect(issues.view(off, 5)).toMatchObject({ projectId: project.id, on: false, chain: 'build' });

    await issues.tick({ ...project, issues: { on: true, chain: 'reviewer' } }, 60_000);
    expect(app.store.list()[0]?.tasks.map((t) => t.agent)).toEqual(['reviewer']);
  });
});
