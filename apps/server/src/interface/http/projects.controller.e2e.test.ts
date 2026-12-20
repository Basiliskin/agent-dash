// Projects end to end: the first project from the start repo, making, editing and archiving projects, and cards
// that work in a project's folder.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, ProjectView } from '@agent-board/events';
import { makeTestRepo } from '../../test-support/test-repo.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { ProjectsController } from './projects.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0' });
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

describe(ProjectsController.name, () => {
  it('starts with a project for the repo the server was started with', async () => {
    const projects = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(projects).toEqual([
      expect.objectContaining({ name: 'repo', description: '', folder: booted.repo, archived: false }),
    ]);
  });

  it('makes a project, and a card in it works in its folder and says which project it belongs to', async () => {
    const folder = makeTestRepo();
    const made = await send('POST', '/projects', { name: 'shop', description: ' Carts. ', folder });
    expect(made.status).toBe(201);
    const project = await json<ProjectView>(made);
    expect(project).toMatchObject({ name: 'shop', description: 'Carts.', folder, cards: 0, openCards: 0 });

    const card = await json<CardSummaryView>(
      await send('POST', '/cards', { title: 'T', goal: 'G', projectId: project.id }),
    );
    expect(card.projectId).toBe(project.id);
    const detail = await json<CardDetailView>(await send('GET', `/cards/${card.id}`));
    expect(detail.repoPath).toBe(folder);
    const listed = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(listed.find((p) => p.id === project.id)).toMatchObject({ cards: 1, openCards: 1 });
  });

  it('puts a card with no project in the start repo’s project', async () => {
    const [first] = await json<ProjectView[]>(await send('GET', '/projects'));
    const card = await json<CardSummaryView>(await send('POST', '/cards', { title: 'T', goal: 'G' }));
    expect(card.projectId).toBe(first?.id);
  });

  it('refuses a taken name, a folder that is not a repo, and a body without a name', async () => {
    const taken = await send('POST', '/projects', { name: 'REPO', folder: makeTestRepo() });
    expect(taken.status).toBe(409);
    expect((await json<{ message: string }>(taken)).message).toBe('A project named repo already exists');
    const plain = mkdtempSync(join(tmpdir(), 'board-plain-'));
    const notRepo = await send('POST', '/projects', { name: 'plain', folder: plain });
    expect(notRepo.status).toBe(409);
    expect((await json<{ message: string }>(notRepo)).message).toContain('is not a git repository');
    expect((await send('POST', '/projects', { folder: plain })).status).toBe(400);
    expect((await send('POST', '/projects', { name: 'x', folder: plain, description: 3 })).status).toBe(400);
  });

  it('edits a project, archives it so no new card can use it, and restores it', async () => {
    const folder = makeTestRepo();
    const project = await json<ProjectView>(await send('POST', '/projects', { name: 'docs', folder }));
    const edited = await send('PUT', `/projects/${project.id}`, { name: 'docs-site', description: 'Docs.', folder });
    expect(await json<ProjectView>(edited)).toMatchObject({ name: 'docs-site', description: 'Docs.' });

    const archived = await send('POST', `/projects/${project.id}/archive`);
    expect(archived.status).toBe(200);
    expect((await json<ProjectView>(archived)).archived).toBe(true);
    const refused = await send('POST', '/cards', { title: 'T', goal: 'G', projectId: project.id });
    expect(refused.status).toBe(409);
    expect((await send('POST', `/projects/${project.id}/archive`)).status).toBe(409);

    const restored = await send('POST', `/projects/${project.id}/restore`);
    expect((await json<ProjectView>(restored)).archived).toBe(false);
  });

  it('turns a project’s issue sync off with a chain of its own, refusing an unknown chain and a bad body', async () => {
    const folder = makeTestRepo();
    const project = await json<ProjectView>(await send('POST', '/projects', { name: 'issues', folder }));
    expect(project.issues).toEqual({ on: true, chain: 'build' });
    const set = await send('PUT', `/projects/${project.id}/issues`, { on: false, chain: 'build-check' });
    expect((await json<ProjectView>(set)).issues).toEqual({ on: false, chain: 'build-check' });
    expect((await send('PUT', `/projects/${project.id}/issues`, { on: true, chain: 'ghost' })).status).toBe(400);
    expect((await send('PUT', `/projects/${project.id}/issues`, { on: 'yes', chain: 'build' })).status).toBe(400);
  });

  it('picks a project’s colour and goes back to the worked-out one, refusing a non-colour', async () => {
    const project = await json<ProjectView>(await send('POST', '/projects', { name: 'paint', folder: makeTestRepo() }));
    expect(project.color).toBeUndefined();
    const set = await send('PUT', `/projects/${project.id}/color`, { color: '#DB2777' });
    expect((await json<ProjectView>(set)).color).toBe('#db2777');
    expect((await send('PUT', `/projects/${project.id}/color`, { color: 'pink' })).status).toBe(409);
    expect((await send('PUT', `/projects/${project.id}/color`, {})).status).toBe(400);
    expect((await send('PUT', '/projects/missing/color', { color: null })).status).toBe(404);
    const back = await send('PUT', `/projects/${project.id}/color`, { color: null });
    expect((await json<ProjectView>(back)).color).toBeUndefined();
  });

  it('picks which kinds of new card a project moves to Ready at once, refusing an unknown kind', async () => {
    const project = await json<ProjectView>(await send('POST', '/projects', { name: 'eager', folder: makeTestRepo() }));
    expect(project.readyAtOnce).toEqual([]);
    const set = await send('PUT', `/projects/${project.id}/ready-at-once`, { readyAtOnce: ['issue', 'own'] });
    expect((await json<ProjectView>(set)).readyAtOnce).toEqual(['own', 'issue']);
    expect((await send('PUT', `/projects/${project.id}/ready-at-once`, { readyAtOnce: ['all'] })).status).toBe(409);
    expect((await send('PUT', `/projects/${project.id}/ready-at-once`, { readyAtOnce: 'own' })).status).toBe(400);
    expect((await send('PUT', '/projects/missing/ready-at-once', { readyAtOnce: [] })).status).toBe(404);
  });

  it('sets how many of a project’s cards may be working, and takes the limit off, refusing a bad number', async () => {
    const project = await json<ProjectView>(await send('POST', '/projects', { name: 'one', folder: makeTestRepo() }));
    expect(project.limit).toBeUndefined();
    expect((await json<ProjectView>(await send('PUT', `/projects/${project.id}/limit`, { limit: 1 }))).limit).toBe(1);
    expect((await send('PUT', `/projects/${project.id}/limit`, { limit: 0 })).status).toBe(409);
    expect((await send('PUT', `/projects/${project.id}/limit`, { limit: '1' })).status).toBe(400);
    const off = await send('PUT', `/projects/${project.id}/limit`, { limit: null });
    expect((await json<ProjectView>(off)).limit).toBeUndefined();
  });

  it('sets a project’s check and takes it off, refusing a bad one', async () => {
    const project = await json<ProjectView>(
      await send('POST', '/projects', { name: 'checked', folder: makeTestRepo() }),
    );
    const set = await send('PUT', `/projects/${project.id}/check`, { check: { command: 'npm run test:e2e' } });
    expect((await json<ProjectView>(set)).check).toEqual({ command: 'npm run test:e2e', timeoutMinutes: 15 });
    const long = { check: { command: 'npm run test:e2e', timeoutMinutes: 121 } };
    expect((await send('PUT', `/projects/${project.id}/check`, long)).status).toBe(409);
    expect((await send('PUT', `/projects/${project.id}/check`, { check: 'npm test' })).status).toBe(400);
    const off = await send('PUT', `/projects/${project.id}/check`, { check: null });
    expect((await json<ProjectView>(off)).check).toBeUndefined();
    expect((await send('PUT', '/projects/missing/check', { check: null })).status).toBe(404);
  });

  it('answers 404 for an unknown project, and 400 for a project and a repo path together', async () => {
    expect((await send('POST', '/projects/missing/archive')).status).toBe(404);
    const both = await send('POST', '/cards', { title: 'T', goal: 'G', projectId: 'p', repoPath: '/r' });
    expect(both.status).toBe(400);
  });
});
