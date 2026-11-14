import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { DEFAULT_ISSUE_TEMPLATE, IssueSources, ProjectIssues } from './project-issues.js';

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
    expect(issues.view(5)).toBeUndefined();

    await issues.tick(project, 60_000);

    const [card] = app.store.list();
    expect(card).toMatchObject({ projectId: project.id, issue: { number: 7 } });
    expect(DEFAULT_ISSUE_TEMPLATE).toBe('build');
    expect(card?.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(issues.view(5)).toMatchObject({ project: 'shop', repo: 'owner/code/shop', everyMinutes: 5 });
  });

  it('shows nothing for a repo not on GitHub, nor for an archived project, which is not read', async () => {
    const { app, project, issues } = await setup();
    app.issues.offGitHub.add('/code/shop');
    await issues.tick(project, 60_000);
    expect(issues.view(5)).toBeUndefined();

    app.issues.offGitHub.delete('/code/shop');
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);
    await issues.tick({ ...project, archived: true }, 60_000);
    expect(issues.view(5)).toBeUndefined();
    expect(app.store.list()).toEqual([]);
  });
});
