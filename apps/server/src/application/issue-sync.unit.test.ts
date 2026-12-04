import { describe, expect, it } from 'vitest';
import type { BoardEvent, IssueSyncView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { fakeApp, InMemoryProjectStore, type FakeApp } from './fakes.test.js';
import { IssueSync, IssueSyncSettings } from './issue-sync.js';
import { IssueSources } from './project-issues.js';
import { DeleteCardCommand, DeleteCardHandler } from './archive-card.js';

const issue = (number: number, labels: string[] = ['agent-board'], title = `Issue ${String(number)}`) => ({
  number,
  title,
  body: 'Steps to reproduce',
  url: `https://github.com/owner/repo/issues/${String(number)}`,
  labels,
});

function cardFor(app: FakeApp, number: number): Card | undefined {
  return app.store.list().find((card) => card.issue?.number === number);
}

function eventsOf(app: FakeApp, number: number): BoardEvent[] {
  return app.store.events.filter((event) => event.cardId === cardFor(app, number)?.id);
}

/** Moves the fixed clock on, so the next tick reads the issues again. */
function later(app: FakeApp, minutes: number): void {
  app.clock.at = new Date(Date.parse(app.clock.at) + minutes * 60_000).toISOString();
}

/** A board whose first project is the fake repo on GitHub, as at start. */
function syncApp(): FakeApp {
  const app = fakeApp();
  app.projects.onModuleInit();
  return app;
}

function firstView(app: FakeApp): IssueSyncView {
  const [view] = app.issueSync.views();
  if (!view) throw new Error('no view');
  return view;
}

describe(IssueSync.name, () => {
  it('makes a Backlog card for each issue a writer labelled, with the chain and work its labels pick', async () => {
    const app = syncApp();
    app.issues.issues = [
      issue(1),
      issue(2, ['agent-board', 'agent-board:builder', 'agent-board:general']),
      issue(3, ['agent-board', 'agent-board:nobody']),
      issue(4),
    ];
    for (const n of [1, 2, 3]) app.issues.writers.add(n);

    await app.issueSync.tick();

    expect(cardFor(app, 1)).toMatchObject({
      column: 'backlog',
      title: 'Issue 1',
      goal: 'Steps to reproduce\n\nFrom GitHub issue https://github.com/owner/repo/issues/1',
      work: { kind: 'repo', repoPath: '/repo' },
      issue: { number: 1, url: 'https://github.com/owner/repo/issues/1' },
    });
    expect(cardFor(app, 1)?.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(cardFor(app, 2)).toMatchObject({ work: { kind: 'general' } });
    expect(cardFor(app, 2)?.tasks.map((t) => t.agent)).toEqual(['builder']);
    expect(cardFor(app, 3)).toBeUndefined();
    expect(cardFor(app, 4)).toBeUndefined();
    expect(eventsOf(app, 1)[0]).toMatchObject({ actor: { kind: 'server' } });

    const view = firstView(app);
    expect(view).toMatchObject({ repo: 'owner/repo', lastSyncAt: app.clock.at });
    expect(view.problems.map((p) => [p.number, p.problem])).toEqual([
      [3, 'There is no agent named nobody'],
      [4, expect.stringContaining('write access') as unknown],
    ]);
  });

  it('reads issues again only every few minutes, makes one card per issue and asks about a writer once', async () => {
    const app = syncApp();
    app.issues.issues = [issue(1)];
    app.issues.writers.add(1);
    await app.issueSync.tick();
    app.issues.issues = [issue(1, ['agent-board'], 'Renamed')];
    later(app, 4);
    await app.issueSync.tick();
    expect(cardFor(app, 1)?.title).toBe('Issue 1');

    later(app, 1);
    await Promise.all([app.issueSync.tick(), app.issueSync.tick()]);
    expect(app.store.list()).toHaveLength(1);
    expect(cardFor(app, 1)?.title).toBe('Renamed');
    expect(app.issues.writerChecks).toBe(1);
  });

  it('lets a card follow its issue only in Backlog, and records once that an issue was closed or unlabelled', async () => {
    const app = syncApp();
    app.issues.issues = [issue(1), issue(2), issue(3), issue(4)];
    for (const n of [1, 2, 3, 4]) app.issues.writers.add(n);
    await app.issueSync.tick();
    const ready = cardFor(app, 1);
    if (ready) app.store.save({ card: { ...ready, column: 'ready' }, events: [] });

    app.issues.issues = [issue(1, ['agent-board'], 'New title'), issue(4)];
    app.issues.states.set(2, { open: false, labels: ['agent-board'] });
    app.issues.states.set(3, { open: true, labels: [] });
    later(app, 5);
    await app.issueSync.tick();
    later(app, 5);
    await app.issueSync.tick();

    expect(cardFor(app, 1)?.title).toBe('Issue 1');
    expect(cardFor(app, 2)?.issue?.left).toBe('closed');
    expect(cardFor(app, 3)?.issue?.left).toBe('unlabelled');
    const types = (n: number) => eventsOf(app, n).map((e) => e.type);
    expect(types(2)).toEqual(['card.created', 'card.issue_left']);
    expect(types(3)).toEqual(['card.created', 'card.issue_left']);
  });

  it('makes no new card for an issue whose Backlog card was deleted, stops following it, and says why', async () => {
    const app = syncApp();
    app.issues.issues = [issue(1), issue(2)];
    for (const n of [1, 2]) app.issues.writers.add(n);
    await app.issueSync.tick();
    for (const n of [1, 2]) {
      const card = cardFor(app, n);
      if (card) await new DeleteCardHandler(app.cards).execute(new DeleteCardCommand(card.id));
    }

    app.issues.issues = [issue(1, ['agent-board'], 'New title')];
    app.issues.states.set(2, { open: false, labels: ['agent-board'] });
    later(app, 5);
    await app.issueSync.tick();

    expect(app.store.list().filter((card) => card.issue !== undefined)).toHaveLength(2);
    expect(cardFor(app, 1)?.title).toBe('Issue 1');
    expect(eventsOf(app, 1).map((e) => e.type)).toEqual(['card.created', 'card.deleted']);
    expect(eventsOf(app, 2).map((e) => e.type)).toEqual(['card.created', 'card.deleted']);
    const view = firstView(app);
    expect(view.problems.map((p) => [p.number, p.problem])).toEqual([[1, 'card deleted']]);
    expect(view.cards).toEqual([]);
  });

  it('leaves a card alone when its issue is open and labelled but missing from the list', async () => {
    const app = syncApp();
    app.issues.issues = [issue(1)];
    app.issues.writers.add(1);
    await app.issueSync.tick();
    app.issues.issues = [];
    later(app, 5);
    await app.issueSync.tick();
    expect(cardFor(app, 1)?.issue?.left).toBeUndefined();
  });

  it('comments once on the issue of an approved card with a pull request, retrying a failed comment', async () => {
    const app = syncApp();
    app.issues.issues = [issue(1)];
    app.issues.writers.add(1);
    await app.issueSync.tick();
    const made = cardFor(app, 1);
    if (made) app.store.save({ card: { ...made, column: 'done', pullRequestUrl: 'https://pr/9' }, events: [] });

    app.issues.failComments = true;
    await app.issueSync.tick();
    expect(firstView(app).problems).toEqual([
      {
        number: 1,
        title: 'Issue 1',
        url: 'https://github.com/owner/repo/issues/1',
        problem: 'Could not comment on the issue: gh: network down',
      },
    ]);

    app.issues.failComments = false;
    await app.issueSync.tick();
    await app.issueSync.tick();
    expect(app.issues.comments).toEqual([
      { folder: '/repo', issue: 1, body: expect.stringContaining('https://pr/9') as unknown },
    ]);
    expect(cardFor(app, 1)?.issue?.commentUrl).toBe('https://github.com/owner/repo/issues/1#issuecomment-1');
    expect(firstView(app).problems).toEqual([]);
  });

  it('says why issues are not synced: gh cannot reach GitHub, no project is on GitHub, or the sync is off', async () => {
    const app = syncApp();
    app.issues.unavailable = 'gh cannot read the repo: offline';
    await app.issueSync.tick();
    expect(app.issueSync.views()).toEqual([
      expect.objectContaining({ project: 'repo', error: 'gh cannot read the repo: offline', problems: [], cards: [] }),
    ]);

    const local = syncApp();
    local.issues.offGitHub.add('/repo');
    await local.issueSync.tick();
    expect(local.issueSync.views()).toEqual([expect.objectContaining({ project: 'repo', untracked: true })]);
    const none = new IssueSync(
      new IssueSources(app.issues, app.jira, app.newCards, app.cards),
      new InMemoryProjectStore(),
      new IssueSyncSettings(5),
    );
    expect(none.views()).toEqual([{ error: 'No project yet', everyMinutes: 5, problems: [], cards: [] }]);

    const sources = new IssueSources(app.issues, app.jira, app.newCards, app.cards);
    const off = new IssueSync(sources, app.projectStore, new IssueSyncSettings(0));
    await off.tick();
    expect(off.views()).toEqual([expect.objectContaining({ error: expect.stringContaining('off') as unknown })]);
  });

  it('reads each active project’s own repo, keeping issue numbers apart, and only comments for an archived one', async () => {
    const app = syncApp();
    const shop = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    const docs = await app.projects.create({ name: 'docs', description: '', folder: '/code/docs' });
    app.issues.offGitHub.add('/code/docs');
    app.issues.issues = [issue(1)];
    app.issues.byFolder.set('/code/shop', [issue(1, ['agent-board'], 'Shop issue')]);
    app.issues.writers.add(1);

    await app.issueSync.tick();

    const cards = app.store.list();
    expect(cards.map((c) => [c.title, c.projectId, c.work])).toEqual([
      ['Issue 1', app.projectStore.list()[0]?.id, { kind: 'repo', repoPath: '/repo' }],
      ['Shop issue', shop.id, { kind: 'repo', repoPath: '/code/shop' }],
    ]);
    expect(app.issueSync.views().map((v) => [v.project, v.repo, v.untracked, v.cards.length])).toEqual([
      ['repo', 'owner/repo', undefined, 1],
      ['shop', 'owner/code/shop', undefined, 1],
      ['docs', undefined, true, 0],
    ]);
    expect(docs.id).toBeDefined();

    app.projects.archive(shop.id, true);
    app.issues.byFolder.set('/code/shop', [issue(2, ['agent-board'], 'Later')]);
    app.issues.writers.add(2);
    later(app, 5);
    await app.issueSync.tick();
    expect(app.store.list()).toHaveLength(2);
    expect(app.issueSync.views().map((v) => v.project)).toEqual(['repo', 'docs']);
  });

  it('shows a project’s new issue settings at once, before the next read', async () => {
    const app = syncApp();
    await app.issueSync.tick();
    const [project] = app.projectStore.list();
    app.projects.setIssues(project?.id ?? '', { on: false, chain: 'reviewer' });
    expect(firstView(app)).toMatchObject({ on: false, chain: 'reviewer' });
  });
});
