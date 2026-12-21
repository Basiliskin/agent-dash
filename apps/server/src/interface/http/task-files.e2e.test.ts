// A task's prototype end to end: its Try it line names an HTML file, the card's task carries it, and the server serves
// that file and the ones it links from the task's branch, sandboxed, until the branch is gone.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  const templates = mkdtempSync(join(tmpdir(), 'board-templates-'));
  const tasks = [
    { agent: 'builder', title: 'Prototype it', checkpoint: true },
    { agent: 'builder', title: 'Build it' },
  ];
  writeFileSync(join(templates, 'prototype.json'), JSON.stringify({ summary: 'Try it first', tasks }));
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '10', AGENT_BOARD_TEMPLATES_DIR: templates });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function waitFor(id: string, until: (card: CardDetailView) => boolean): Promise<CardDetailView> {
  for (let i = 0; i < 300; i += 1) {
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    if (until(card)) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached the expected state`);
}

/** A card stopped at its checkpoint, whose task committed a page and its styles and said to open the page. */
async function prototypeCard(): Promise<CardDetailView> {
  vi.stubEnv('FAKE_CLAUDE_FIXTURE', 'prototype.jsonl');
  const created = await fetch(`${booted.url}/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Menu', goal: 'Try menus', template: 'prototype' }),
  });
  const { id } = (await created.json()) as CardSummaryView;
  await fetch(`${booted.url}/cards/${id}/ready`, { method: 'POST' });
  const card = await waitFor(id, (c) => c.column === 'needs_review');
  const worktree = card.review?.checkpoint?.worktreePath ?? '';
  mkdirSync(join(worktree, 'apps/x'), { recursive: true });
  writeFileSync(join(worktree, 'apps/x/demo.html'), '<link rel="stylesheet" href="../theme.css"><p>menu</p>');
  writeFileSync(join(worktree, 'apps/theme.css'), 'p { color: red }');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: worktree });
  git('add', '.');
  git('commit', '-q', '-m', 'prototype');
  return card;
}

describe('a task’s prototype', () => {
  it('is named on the task and served from its branch with the files it links, sandboxed', async () => {
    const card = await prototypeCard();
    const [task] = card.tasks;
    expect(task?.prototype).toBe('apps/x/demo.html');

    const base = `${booted.url}/cards/${card.id}/tasks/${task?.id ?? ''}/files`;
    const page = await fetch(`${base}/apps/x/demo.html`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('content-security-policy')).toBe('sandbox allow-scripts allow-popups');
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await page.text()).toContain('<p>menu</p>');

    const styles = await fetch(new URL('../theme.css', `${base}/apps/x/demo.html`));
    expect(styles.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(await styles.text()).toBe('p { color: red }');
  });

  it('is not found for a file the branch does not hold, a path out of it, or another card’s task', async () => {
    const card = await prototypeCard();
    const base = `${booted.url}/cards/${card.id}/tasks/${card.tasks[0]?.id ?? ''}/files`;
    expect((await fetch(`${base}/apps/x/gone.html`)).status).toBe(404);
    expect((await fetch(`${base}/%2E%2E/%2E%2E/etc/passwd`)).status).toBe(404);
    expect((await fetch(`${booted.url}/cards/${card.id}/tasks/nope/files/a.html`)).status).toBe(404);
  });
});
