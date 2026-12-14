// Review steps end to end: a project sets the reviewers every new repo card gets after its work, and how strict.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardDetailView, ProjectView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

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

describe('review steps', () => {
  it('sets a project’s steps, refusing an agent that does not review (409), no change (409) and a bad body (400)', async () => {
    const [project] = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(project?.review).toEqual({ steps: [], strictness: 'normal' });
    const path = `/projects/${String(project?.id)}/review`;
    const review = { steps: [{ agent: 'security-reviewer' }], strictness: 'strict' };
    expect(await json<ProjectView>(await send('PUT', path, review))).toMatchObject({ review });
    expect((await send('PUT', path, review)).status).toBe(409);
    expect((await send('PUT', path, { steps: [{ agent: 'builder' }], strictness: 'normal' })).status).toBe(409);
    expect((await send('PUT', path, { steps: 'reviewer', strictness: 'normal' })).status).toBe(400);
    expect((await send('PUT', '/projects/missing/review', { steps: [], strictness: 'normal' })).status).toBe(404);

    const made = await json<{ id: string }>(
      await send('POST', '/cards', { title: 'Add hello', goal: 'Add GET /hello', projectId: project?.id }),
    );
    const card = await json<CardDetailView>(await send('GET', `/cards/${made.id}`));
    expect(card.tasks.map((t) => t.agent)).toEqual(['builder', 'security-reviewer']);
  });
});
