import { describe, expect, it } from 'vitest';
import type { HelpArticleView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { backlogCard, runningCard } from '../domain/fixtures.test.js';
import { createProject, archiveProject } from '../domain/project.js';
import { fakeApp } from './fakes.test.js';
import {
  GetGettingStartedHandler,
  GetGettingStartedQuery,
  GetHelpHandler,
  GetHelpQuery,
  HelpArticles,
  SetupChecks,
} from './help.js';

class FakeArticles extends HelpArticles {
  articles: HelpArticleView[] = [];
  list(): Promise<HelpArticleView[]> {
    return Promise.resolve(this.articles);
  }
}

class FakeChecks extends SetupChecks {
  claudeRuns = false;
  githubLoggedIn = false;
  claude(): Promise<boolean> {
    return Promise.resolve(this.claudeRuns);
  }
  github(): Promise<boolean> {
    return Promise.resolve(this.githubLoggedIn);
  }
}

const article = (id: string, order: number, body = ''): HelpArticleView => ({
  id,
  title: id,
  group: 'Use',
  order,
  pages: [],
  body,
});

const STEPS = [
  '## Claude Code is installed and logged in',
  '## A project is set up',
  '## GitHub is connected (optional)',
  '## Make your first card',
  '## Move it to Ready and watch it run',
  '## Review what it did',
].join('\n');

function setup() {
  const app = fakeApp();
  const articles = new FakeArticles();
  const checks = new FakeChecks();
  articles.articles = [article('auto', 100), article('getting-started', 0, STEPS)];
  const handler = new GetGettingStartedHandler(articles, checks, app.cards, app.projectStore);
  const done = async () => (await handler.execute()).filter((s) => s.done).map((s) => s.id);
  const put = (card: Card) => app.store.cards.set(card.id, card);
  return { app, articles, checks, handler, done, put };
}

describe(GetHelpHandler.name, () => {
  it('answers a query with no parameters', () => {
    expect(new GetHelpQuery()).toBeInstanceOf(GetHelpQuery);
    expect(new GetGettingStartedQuery()).toBeInstanceOf(GetGettingStartedQuery);
  });

  it('lists the articles in contents order', async () => {
    const { articles } = setup();
    expect((await new GetHelpHandler(articles).execute()).map((a) => a.id)).toEqual(['getting-started', 'auto']);
  });
});

describe(GetGettingStartedHandler.name, () => {
  it('ticks nothing on a fresh board with no claude, gh or project', async () => {
    const { handler, done } = setup();
    expect((await handler.execute()).map((s) => s.title)).toEqual([
      'Claude Code is installed and logged in',
      'A project is set up',
      'GitHub is connected (optional)',
      'Make your first card',
      'Move it to Ready and watch it run',
      'Review what it did',
    ]);
    expect(await done()).toEqual([]);
  });

  it('ticks what it can check on this machine', async () => {
    const { checks, done } = setup();
    checks.claudeRuns = true;
    checks.githubLoggedIn = true;
    expect(await done()).toEqual(['claude-code-is-installed-and-logged-in', 'github-is-connected-optional']);
  });

  it('counts only active projects', async () => {
    const { app, done } = setup();
    const ctx = app.cards.context();
    const made = createProject({ name: 'shop', description: '', folder: '/code/shop' }, ctx);
    app.projectStore.save(archiveProject(made.project, true, ctx));
    expect(await done()).toEqual([]);
    app.projectStore.save(createProject({ name: 'cafe', description: '', folder: '/code/cafe' }, ctx));
    expect(await done()).toEqual(['a-project-is-set-up']);
  });

  it('ticks a made card, then a started one, then one that reached Done', async () => {
    const { put, done } = setup();
    put(backlogCard());
    expect(await done()).toEqual(['make-your-first-card']);
    put(runningCard());
    expect(await done()).toEqual(['make-your-first-card', 'move-it-to-ready-and-watch-it-run']);
    put({ ...backlogCard(), id: 'done-card', column: 'done' });
    expect(await done()).toEqual(['make-your-first-card', 'move-it-to-ready-and-watch-it-run', 'review-what-it-did']);
  });

  it('does not count a cancelled task as started', async () => {
    const { put, done } = setup();
    const card = backlogCard();
    put({ ...card, tasks: card.tasks.map((t) => ({ ...t, status: 'cancelled' })) });
    expect(await done()).toEqual(['make-your-first-card']);
  });

  it('has no steps without a getting-started article', async () => {
    const { articles, handler } = setup();
    articles.articles = [article('auto', 100)];
    expect(await handler.execute()).toEqual([]);
  });
});
