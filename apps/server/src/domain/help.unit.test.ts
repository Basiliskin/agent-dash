import { describe, expect, it } from 'vitest';
import {
  ARTICLE_ID,
  CHECKED_STEPS,
  GETTING_STARTED,
  checklist,
  parseArticle,
  slug,
  sortArticles,
  type SetupFacts,
} from './help.js';

const AUTO = `---
title: Auto
group: Use
order: 100
pages: settings, board
---

Auto answers for you.
`;

describe('parseArticle', () => {
  it('reads the header and keeps the body', () => {
    expect(parseArticle('auto', AUTO)).toEqual({
      id: 'auto',
      title: 'Auto',
      group: 'Use',
      order: 100,
      pages: ['settings', 'board'],
      body: 'Auto answers for you.',
    });
  });

  it('shows an article no page names on no page, and skips lines that are not fields', () => {
    const text = '---\r\ntitle: Install\r\ngroup: Set up\r\n# a note\r\norder: 10\r\n---\r\n## What you need';
    expect(parseArticle('install', text)).toMatchObject({ pages: [], body: '## What you need' });
  });

  it('says what is wrong with a header, naming the file', () => {
    expect(() => parseArticle('a', 'No header')).toThrow('docs/help/a.md needs a header between --- lines');
    expect(() => parseArticle('a', '---\ngroup: Use\n---\n')).toThrow('docs/help/a.md needs "title"');
    expect(() => parseArticle('a', '---\ntitle: A\n---\n')).toThrow('"group" is one of Get started, Set up');
    expect(() => parseArticle('a', '---\ntitle: A\ngroup: Use\n---\n')).toThrow('"order" is a whole number');
    expect(() => parseArticle('a', '---\ntitle: A\ngroup: Use\norder: -1\n---\n')).toThrow('"order" is a whole');
    expect(() => parseArticle('a', '---\ntitle: A\ngroup: Use\norder: 1\npages: board, help\n---\n')).toThrow(
      'docs/help/a.md: "help" is not a page; pick from board, routines, archive',
    );
  });
});

describe('ARTICLE_ID', () => {
  it('is a file name in lower case, so README.md is not an article, and the checklist is one', () => {
    expect(ARTICLE_ID.test('task-failed')).toBe(true);
    expect(ARTICLE_ID.test(GETTING_STARTED)).toBe(true);
    expect(ARTICLE_ID.test('README')).toBe(false);
  });
});

describe('sortArticles', () => {
  it('puts them by order, then by id', () => {
    const article = { title: 't', group: 'Use' as const, pages: [], body: '' };
    const sorted = sortArticles([
      { ...article, id: 'c', order: 20 },
      { ...article, id: 'b', order: 10 },
      { ...article, id: 'a', order: 20 },
    ]);
    expect(sorted.map((a) => a.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('slug', () => {
  it('turns a heading into a step id', () => {
    expect(slug('GitHub is connected (optional)')).toBe('github-is-connected-optional');
  });
});

describe('checklist', () => {
  const NONE: SetupFacts = {
    claude: false,
    github: false,
    projects: 0,
    cardMade: false,
    taskStarted: false,
    cardReviewed: false,
  };
  const ALL: SetupFacts = {
    claude: true,
    github: true,
    projects: 1,
    cardMade: true,
    taskStarted: true,
    cardReviewed: true,
  };
  const BODY = [
    'Six steps.',
    ...CHECKED_STEPS.map((id) => `## ${id.replace(/-/g, ' ').replace('optional', '(optional)')}\n\nText for ${id}.`),
    '## Something new',
    'Not checked by the board.',
  ].join('\n\n');

  it('makes a step of each ## heading, with the text under it', () => {
    const steps = checklist(BODY, NONE);
    expect(steps.map((s) => s.id)).toEqual([...CHECKED_STEPS, 'something-new']);
    expect(steps[0]).toEqual({
      id: 'claude-code-is-installed-and-logged-in',
      title: 'claude code is installed and logged in',
      body: 'Text for claude-code-is-installed-and-logged-in.',
      done: false,
      optional: false,
    });
    expect(steps.filter((s) => s.optional).map((s) => s.id)).toEqual(['github-is-connected-optional']);
  });

  it('ticks each step the board knows is done, and never one it cannot check', () => {
    expect(checklist(BODY, ALL).map((s) => s.done)).toEqual([...CHECKED_STEPS.map(() => true), false]);
    for (const fact of Object.keys(ALL) as (keyof SetupFacts)[]) {
      const one: SetupFacts = { ...NONE, [fact]: ALL[fact] };
      const done = checklist(BODY, one).filter((s) => s.done);
      expect(done).toHaveLength(1);
    }
  });
});
