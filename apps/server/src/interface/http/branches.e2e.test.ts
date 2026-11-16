// A project's task branches end to end: listed with their status, deleted locally after the server checks again,
// and recorded with their tips under the project.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BranchesDeletedView,
  CardDetailView,
  CardSummaryView,
  ProjectBranchesView,
  ProjectView,
} from '@agent-board/events';
import { makeTestRepo } from '../../test-support/test-repo.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
let project: ProjectView;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0' });
  [project] = (await (await fetch(`${booted.url}/projects`)).json()) as [ProjectView];
});

afterAll(async () => {
  await booted.app.close();
});

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    cwd: booted.repo,
    encoding: 'utf8',
  }).trim();

/** A card whose builder task finished, waiting in Needs review with its worktree still there. */
async function cardInReview(): Promise<CardSummaryView> {
  const card = await json<CardSummaryView>(await send('POST', '/cards', { title: 'Add cart', goal: 'G' }));
  await send('POST', `/cards/${card.id}/ready`);
  for (let i = 0; i < 200; i += 1) {
    const detail = await json<CardDetailView>(await send('GET', `/cards/${card.id}`));
    if (detail.column === 'needs_review') return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the card never reached review');
}

const statuses = (view: ProjectBranchesView) => Object.fromEntries(view.branches.map((b) => [b.name, b.status]));

describe('project branches', () => {
  it('lists task branches with their status, deletes after checking again, and records their tips', async () => {
    const card = await cardInReview();
    git('branch', 'task/empty');
    git('checkout', '-q', '-b', 'task/work');
    writeFileSync(join(booted.repo, 'work.txt'), 'work');
    git('add', 'work.txt');
    git('commit', '-q', '-m', 'work');
    git('checkout', '-q', 'main');
    git('branch', 'feature');
    const workSha = git('rev-parse', 'task/work');

    const view = await json<ProjectBranchesView>(await send('GET', `/projects/${project.id}/branches`));
    expect(view).toMatchObject({ projectId: project.id, base: 'main' });
    expect(view.gitBytes).toBeGreaterThan(0);
    const own = view.branches.find((b) => b.card?.id === card.id);
    expect(own).toMatchObject({ status: 'keep', agent: 'builder', card: { title: 'Add cart' } });
    expect(statuses(view)).toEqual({ [own?.name ?? '']: 'keep', 'task/empty': 'safe', 'task/work': 'check' });

    const kept = await send('DELETE', `/projects/${project.id}/branches`, { branches: [own?.name], confirm: true });
    expect(kept.status).toBe(409);
    expect((await json<{ message: string }>(kept)).message).toContain('is kept');
    const unconfirmed = await send('DELETE', `/projects/${project.id}/branches`, { branches: ['task/work'] });
    expect(unconfirmed.status).toBe(409);
    expect((await json<{ message: string }>(unconfirmed)).message).toContain('needs a confirm');
    const other = await send('DELETE', `/projects/${project.id}/branches`, { branches: ['feature'], confirm: true });
    expect(other.status).toBe(409);

    const deleted = await send('DELETE', `/projects/${project.id}/branches`, {
      branches: ['task/empty', 'task/work'],
      confirm: true,
    });
    expect(deleted.status).toBe(200);
    expect((await json<BranchesDeletedView>(deleted)).deleted.map((b) => b.name)).toEqual(['task/empty', 'task/work']);
    expect(git('branch', '--list', 'task/empty', 'task/work', 'feature')).toBe('feature');
    const after = await json<ProjectBranchesView>(await send('GET', `/projects/${project.id}/branches`));
    expect(after.branches.map((b) => b.name)).toEqual([own?.name]);

    const db = new DatabaseSync(join(booted.dataDir, 'board.db'), { readOnly: true });
    const rows = db
      .prepare("SELECT card_id, body FROM domain_events WHERE type = 'project.branches_deleted'")
      .all() as { card_id: string; body: string }[];
    db.close();
    expect(rows.map((r) => r.card_id)).toEqual([project.id]);
    expect(JSON.parse(rows[0]?.body ?? '{}')).toMatchObject({
      actor: { kind: 'user' },
      branches: [
        { name: 'task/empty', sha: expect.stringMatching(/^[0-9a-f]{40}$/) as string },
        { name: 'task/work', sha: workSha },
      ],
    });
    // The tip brings the branch back.
    git('branch', 'task/work', workSha);
    expect(git('rev-parse', 'task/work')).toBe(workSha);
  });

  it('refuses a bad body, an unknown project and an archived one', async () => {
    expect((await send('DELETE', `/projects/${project.id}/branches`, { branches: 'task/x' })).status).toBe(400);
    expect(
      (await send('DELETE', `/projects/${project.id}/branches`, { branches: ['task/x'], confirm: 'yes' })).status,
    ).toBe(400);
    expect((await send('GET', '/projects/missing/branches')).status).toBe(404);
    const other = await json<ProjectView>(await send('POST', '/projects', { name: 'old', folder: makeTestRepo() }));
    await send('POST', `/projects/${other.id}/archive`);
    const archived = await send('GET', `/projects/${other.id}/branches`);
    expect(archived.status).toBe(409);
    expect((await json<{ message: string }>(archived)).message).toBe('Project old is archived');
  });
});
