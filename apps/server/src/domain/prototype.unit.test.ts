import { describe, expect, it } from 'vitest';
import type { Card, Task } from './card.js';
import { branchPath, prototypeFile, prototypeMediaType, prototypeOf } from './prototype.js';
import { checkpointCard, finished, generalRunningCard } from './fixtures.test.js';

const OPENS = '## Done\nBuilt it.\nTry it: `open apps/board/menu-prototype.html`\n## Found\nx\n## Left\nx\n## Risks\nx';

describe('prototypeFile', () => {
  it('is the HTML file an open command names, from the root of the branch', () => {
    expect(prototypeFile('open apps/board/menu-prototype.html')).toBe('apps/board/menu-prototype.html');
    expect(prototypeFile("open './x/demo.htm'")).toBe('x/demo.htm');
    expect(prototypeFile('open "demo page.html"')).toBe('demo page.html');
  });

  it('joins the folder a cd goes into first', () => {
    expect(prototypeFile("cd 'apps/board' && open proto/menu.html")).toBe('apps/board/proto/menu.html');
  });

  it('is nothing for any other command, or a path that leaves the branch', () => {
    expect(prototypeFile(undefined)).toBeUndefined();
    expect(prototypeFile('npm run dev')).toBeUndefined();
    expect(prototypeFile('open notes.md')).toBeUndefined();
    expect(prototypeFile('open /tmp/x.html')).toBeUndefined();
    expect(prototypeFile('open ../x.html')).toBeUndefined();
    expect(prototypeFile('cd /tmp && open x.html')).toBeUndefined();
    expect(prototypeFile('npm i && open x.html')).toBeUndefined();
    expect(prototypeFile('cd a && cd b && open x.html')).toBeUndefined();
  });
});

describe('branchPath', () => {
  it('drops . and empty parts', () => {
    expect(branchPath('./a//b/./c.css')).toBe('a/b/c.css');
  });

  it('is nothing from the disk root or the home folder, upwards, with a backslash, or empty', () => {
    for (const path of ['/etc/passwd', '~/x', 'a/../../b', 'a\\b', 'a\0b', '', './']) {
      expect(branchPath(path)).toBeUndefined();
    }
  });
});

describe('prototypeOf', () => {
  const task = (card: Card): Task => {
    const [first] = card.tasks;
    if (!first) throw new Error('The card has no task');
    return first;
  };

  it('is the file a repo task with a branch opens, when its agent changes files', () => {
    const card = checkpointCard(undefined, OPENS);
    expect(prototypeOf(card, task(card), true)).toBe('apps/board/menu-prototype.html');
  });

  it('is nothing for an agent that changes no files, a task without a branch, or general work', () => {
    const card = checkpointCard(undefined, OPENS);
    expect(prototypeOf(card, task(card), false)).toBeUndefined();
    const { branch, ...noBranch } = task(card);
    expect(branch).toBeDefined();
    expect(prototypeOf(card, noBranch, true)).toBeUndefined();
    const general = finished(generalRunningCard(), OPENS);
    expect(prototypeOf(general, task(general), true)).toBeUndefined();
  });
});

describe('prototypeMediaType', () => {
  it('serves the page, its styles, scripts and pictures as what they are, and anything else as bytes', () => {
    expect(prototypeMediaType('a/x.HTML')).toBe('text/html; charset=utf-8');
    expect(prototypeMediaType('theme.css')).toBe('text/css; charset=utf-8');
    expect(prototypeMediaType('logo.svg')).toBe('image/svg+xml');
    expect(prototypeMediaType('data.bin')).toBe('application/octet-stream');
    expect(prototypeMediaType('Makefile')).toBe('application/octet-stream');
  });
});
