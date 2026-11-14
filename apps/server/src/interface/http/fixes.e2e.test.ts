// Fixing a final message end to end: the board asks the agent once on its own to fix a handoff note that lacks
// parts, then stops the card; the user can ask again with one click, without writing a comment.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CardDetailView, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_FIXTURE: 'no-handoff.jsonl' });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function post(path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function stopped(id: string): Promise<CardDetailView> {
  for (let i = 0; i < 300; i += 1) {
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    if (card.column === 'needs_review') return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never stopped for review`);
}

const fixAsks = async (id: string): Promise<number> => {
  const trace = (await (await fetch(`${booted.url}/cards/${id}/trace`)).json()) as TraceEntryView[];
  return trace.filter((e) => e.text.startsWith('Asked to fix its final message')).length;
};

describe('a task whose handoff note lacks parts', () => {
  it('is asked once to fix it, then stops the card with a one-click way to ask again', async () => {
    const created = (await (
      await post('/cards', { title: 'Hello', goal: 'Add GET /hello' })
    ).json()) as CardSummaryView;
    await post(`/cards/${created.id}/ready`);
    const card = await stopped(created.id);
    expect(card.review).toMatchObject({ reason: 'task_failed', fixable: true });
    expect(await fixAsks(card.id)).toBe(1);

    const asked = await post(`/cards/${card.id}/fix`);
    expect(((await asked.json()) as CardSummaryView).column).toBe('running');
    await stopped(card.id);
    expect(await fixAsks(card.id)).toBe(2);
  });

  it('refuses a card that is not waiting on a fix', async () => {
    const created = (await (await post('/cards', { title: 'Later', goal: 'Not started' })).json()) as CardSummaryView;
    expect((await post(`/cards/${created.id}/fix`)).status).toBe(409);
  });
});
