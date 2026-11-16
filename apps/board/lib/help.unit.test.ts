import { describe, expect, it } from 'vitest';
import type { HelpArticleView, HelpStepView } from '@agent-board/events';
import {
  articleHref,
  articlesForPage,
  checklistLine,
  goToPage,
  helpContents,
  linkedArticle,
  matchesSearch,
  neighbours,
  shownArticle,
  stepsLeft,
} from './help';

const article = (id: string, group: HelpArticleView['group'], pages: HelpArticleView['pages'] = []) => ({
  id,
  title: id.replace('-', ' '),
  group,
  order: 0,
  pages,
  body: `About ${id}.`,
});

const INSTALL = article('install', 'Set up');
const AUTO = article('auto', 'Use', ['settings', 'board']);
const ARTICLES: HelpArticleView[] = [
  article('getting-started', 'Get started', ['board']),
  INSTALL,
  AUTO,
  article('limits', 'Use', ['fleet']),
];

describe('articleHref', () => {
  it('is the Help page with the article in the hash', () => {
    expect(articleHref('auto')).toBe('/help#auto');
  });
});

describe('linkedArticle', () => {
  it('names the article a link to its file points at', () => {
    expect(linkedArticle('auto.md')).toBe('auto');
    expect(linkedArticle('task-failed.md#retry')).toBe('task-failed');
  });

  it('names none for any other link', () => {
    expect(linkedArticle('https://example.com/auto.md')).toBeUndefined();
    expect(linkedArticle('../playbook.md')).toBeUndefined();
    expect(linkedArticle('http://localhost:4310')).toBeUndefined();
  });
});

describe('matchesSearch', () => {
  it('needs every word, in the title or the text, in any case', () => {
    expect(matchesSearch(AUTO, '')).toBe(true);
    expect(matchesSearch(AUTO, 'ABOUT auto')).toBe(true);
    expect(matchesSearch(AUTO, 'about limits')).toBe(false);
  });
});

describe('shownArticle', () => {
  it('shows the article the hash names, Getting started too, checklist or not', () => {
    expect(shownArticle(ARTICLES, 'auto', true)).toBe(AUTO);
    expect(shownArticle(ARTICLES, 'getting-started', true)).toBe(ARTICLES[0]);
  });

  it('with no hash, passes over Getting started while the checklist shows', () => {
    expect(shownArticle(ARTICLES, undefined, true)).toBe(INSTALL);
    expect(shownArticle(ARTICLES, 'gone', true)).toBe(INSTALL);
  });

  it('with no hash, shows the first article once the checklist is gone', () => {
    expect(shownArticle(ARTICLES, undefined, false)).toBe(ARTICLES[0]);
  });

  it('shows none before the articles load', () => {
    expect(shownArticle([], undefined, true)).toBeUndefined();
    expect(shownArticle([], undefined, false)).toBeUndefined();
  });
});

describe('helpContents', () => {
  it('groups the articles in order', () => {
    expect(helpContents(ARTICLES, '').map((g) => [g.group, g.articles.map((a) => a.id)])).toEqual([
      ['Get started', ['getting-started']],
      ['Set up', ['install']],
      ['Use', ['auto', 'limits']],
    ]);
  });

  it('keeps only the articles that match, and no empty group', () => {
    expect(helpContents(ARTICLES, 'limits').map((g) => [g.group, g.articles.map((a) => a.id)])).toEqual([
      ['Use', ['limits']],
    ]);
  });
});

describe('articlesForPage', () => {
  it('lists the articles that name the page', () => {
    expect(articlesForPage(ARTICLES, 'board').map((a) => a.id)).toEqual(['getting-started', 'auto']);
    expect(articlesForPage(ARTICLES, 'agents')).toEqual([]);
  });
});

describe('neighbours', () => {
  it('finds the articles before and after', () => {
    expect(neighbours(ARTICLES, 'install')).toEqual({ previous: ARTICLES[0], next: ARTICLES[2] });
    expect(neighbours(ARTICLES, 'getting-started')).toEqual({ next: ARTICLES[1] });
    expect(neighbours(ARTICLES, 'limits')).toEqual({ previous: ARTICLES[2] });
    expect(neighbours(ARTICLES, 'gone')).toEqual({});
  });
});

describe('goToPage', () => {
  it('leads to the first page the article names', () => {
    expect(goToPage(AUTO)).toMatchObject({ href: '/settings', label: 'Settings' });
    expect(goToPage(INSTALL)).toBeUndefined();
  });
});

describe('the checklist', () => {
  const step = (id: string, done: boolean, optional = false): HelpStepView => ({
    id,
    title: id,
    body: '',
    done,
    optional,
  });

  it('counts the steps left and done, optional ones left out', () => {
    const steps = [step('claude', true), step('github', false, true), step('card', false)];
    expect(stepsLeft(steps)).toBe(1);
    expect(checklistLine(steps)).toBe('1 of 2 done');
    expect(stepsLeft([step('claude', true), step('github', false, true)])).toBe(0);
  });
});
