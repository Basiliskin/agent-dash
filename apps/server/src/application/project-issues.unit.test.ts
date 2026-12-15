import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { DeleteCardCommand, DeleteCardHandler } from './archive-card.js';
import { CARD_DELETED, IssueSources, ProjectIssues } from './project-issues.js';

const issue = { number: 7, title: 'Fix it', body: '', url: 'https://github.com/o/r/issues/7', labels: ['agent-board'] };

async function setup() {
  const app = fakeApp();
  const project = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
  const issues = new ProjectIssues(new IssueSources(app.issues, app.jira, app.newCards, app.cards), project);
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

  it('starts an issue card at once only when the project starts issue cards and a writer opened the issue', async () => {
    const { app, project, issues } = await setup();
    app.projects.setReadyAtOnce(project.id, ['issue']);
    const opened = (number: number, author?: string) => ({ ...issue, number, ...(author ? { author } : {}) });
    app.issues.byFolder.set('/code/shop', [opened(7, 'owner'), opened(8, 'stranger'), opened(9), opened(10, 'broken')]);
    for (const n of [7, 8, 9, 10]) app.issues.writers.add(n);
    app.issues.canPush.add('owner');

    await issues.tick(app.projects.get(project.id), 60_000);

    const column = (n: number) => app.store.list().find((c) => c.issue?.number === n)?.column;
    expect(column(7)).not.toBe('backlog');
    for (const n of [8, 9, 10]) expect(column(n)).toBe('backlog');
    const held = app.store.list().find((c) => c.issue?.number === 8);
    const created = app.store.history(held?.id ?? '').find((e) => e.type === 'card.created');
    expect(created).toMatchObject({ waitsInBacklog: expect.stringContaining('without write access') as unknown });
    expect(app.store.history(held?.id ?? '').map((e) => e.type)).toEqual(['card.created']);
  });

  it('asks nothing about who wrote an issue when its project leaves issue cards in Backlog', async () => {
    const { app, project, issues } = await setup();
    app.issues.byFolder.set('/code/shop', [{ ...issue, author: 'broken' }]);
    app.issues.writers.add(7);

    await issues.tick(project, 60_000);

    const [card] = app.store.list();
    expect(card?.column).toBe('backlog');
    expect(app.store.history(card?.id ?? '')[0]).not.toHaveProperty('waitsInBacklog');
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

  it('marks a project whose repo is not on GitHub as following none, and shows nothing for an archived one', async () => {
    const { app, project, issues } = await setup();
    app.issues.offGitHub.add('/code/shop');
    await issues.tick(project, 60_000);
    expect(issues.view(project, 5)).toEqual({
      untracked: true,
      project: 'shop',
      projectId: project.id,
      on: true,
      chain: 'build',
      everyMinutes: 5,
      problems: [],
      cards: [],
    });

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

describe('a project following Jira', () => {
  const jira = { site: 'acme.atlassian.net', key: 'SHOP' };
  const jiraIssue = (n: number) => ({
    number: n,
    key: `SHOP-${String(n)}`,
    title: `Jira issue ${String(n)}`,
    body: 'Do it',
    url: `https://acme.atlassian.net/browse/SHOP-${String(n)}`,
    labels: ['agent-board'],
  });

  it('makes cards from the issues the token’s own account labelled, and lists the others', async () => {
    const { app, project, issues } = await setup();
    const followed = { ...project, issues: { on: true, chain: 'build', jira } };
    app.jira.issues = [jiraIssue(3), jiraIssue(4)];
    app.jira.mine.add('SHOP-3');
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);

    await issues.tick(followed, 60_000);

    expect(app.store.list().map((c) => c.issue)).toEqual([{ number: 3, key: 'SHOP-3', url: jiraIssue(3).url }]);
    expect(app.store.list()[0]?.goal).toBe(`Do it\n\nFrom Jira issue ${jiraIssue(3).url}`);
    expect(issues.view(followed, 5)).toMatchObject({ jira, repo: 'SHOP on acme.atlassian.net' });
    expect(issues.view(followed, 5)?.problems).toEqual([
      { ...link(jiraIssue(4)), problem: expect.stringContaining('the account whose token the board uses') as unknown },
    ]);
  });

  it('starts a Jira issue card at once only when the token’s own account wrote all of its text', async () => {
    const { app, project, issues } = await setup();
    app.projects.setReadyAtOnce(project.id, ['issue']);
    const followed = { ...app.projects.get(project.id), issues: { on: true, chain: 'build', jira } };
    app.jira.issues = [jiraIssue(3), jiraIssue(4)];
    app.jira.mine.add('SHOP-3');
    app.jira.mine.add('SHOP-4');
    app.jira.writtenByMine.add('SHOP-3');

    await issues.tick(followed, 60_000);

    const card = (key: string) => app.store.list().find((c) => c.issue?.key === key);
    expect(card('SHOP-3')?.column).not.toBe('backlog');
    expect(card('SHOP-4')?.column).toBe('backlog');
    expect(app.store.history(card('SHOP-4')?.id ?? '')[0]).toMatchObject({
      waitsInBacklog: expect.stringContaining('another account than the board’s') as unknown,
    });
  });

  it('reads a newly picked Jira project at once, forgetting what GitHub’s last read found', async () => {
    const { app, project, issues } = await setup();
    app.issues.byFolder.set('/code/shop', [issue]);
    await issues.tick(project, 60_000);
    expect(issues.view(project, 5)?.problems).toHaveLength(1);
    const followed = { ...project, issues: { on: true, chain: 'build', jira } };
    expect(issues.view(followed, 5)).toMatchObject({ problems: [] });
    expect(issues.view(followed, 5)).not.toHaveProperty('repo');

    app.jira.issues = [jiraIssue(3)];
    app.jira.mine.add('SHOP-3');
    await issues.tick(followed, 60 * 60_000);

    expect(app.store.list().map((c) => c.issue?.key)).toEqual(['SHOP-3']);
    expect(issues.view(followed, 5)).toMatchObject({ repo: 'SHOP on acme.atlassian.net', problems: [] });
  });

  it('comments on the issue once its card is approved, and records an issue that was Done', async () => {
    const { app, project, issues } = await setup();
    const followed = { ...project, issues: { on: true, chain: 'build', jira } };
    app.jira.issues = [jiraIssue(3), jiraIssue(5)];
    app.jira.mine.add('SHOP-3').add('SHOP-5');
    await issues.tick(followed, 60_000);
    const [approved, other] = app.store.list();
    if (!approved || !other) throw new Error('no cards');
    app.store.save({ card: { ...approved, column: 'done', pullRequestUrl: 'https://pr/1' }, events: [] });
    app.jira.issues = [jiraIssue(3)];
    app.jira.states.set('SHOP-5', { open: false, labels: ['agent-board'] });

    await issues.tick(followed, 0);

    expect(app.jira.comments).toEqual([
      { project: jira, key: 'SHOP-3', body: expect.stringContaining('https://pr/1') as unknown },
    ]);
    expect(app.cards.load(approved.id).issue?.commentUrl).toContain('SHOP-3');
    expect(app.cards.load(other.id).issue?.left).toBe('closed');
  });

  it('leaves the GitHub issue cards alone once the project follows Jira, and shows why Jira cannot be read', async () => {
    const { app, project, issues } = await setup();
    app.issues.byFolder.set('/code/shop', [issue]);
    app.issues.writers.add(7);
    await issues.tick(project, 60_000);
    const [card] = app.store.list();
    if (!card) throw new Error('no card');
    app.store.save({ card: { ...card, column: 'done', pullRequestUrl: 'https://pr/1' }, events: [] });
    app.issues.byFolder.set('/code/shop', []);
    const followed = { ...project, issues: { on: true, chain: 'build', jira } };

    await issues.tick(followed, 0);
    expect(app.issues.comments).toEqual([]);
    expect(app.cards.load(card.id).issue?.left).toBeUndefined();

    app.jira.unavailable = 'Jira refused the token';
    await issues.tick(followed, 0);
    expect(issues.view(followed, 5)).toMatchObject({ jira, error: 'Jira refused the token' });
  });
});

function link(t: { number: number; key: string; title: string; url: string }) {
  return { number: t.number, key: t.key, title: t.title, url: t.url };
}
