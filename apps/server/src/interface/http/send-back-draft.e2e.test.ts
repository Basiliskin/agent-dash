// Send-back drafts end to end: a task fails on its turn limit, the fake claude writes the comment to send it back
// with, and the card's review carries it until the user sends the task back.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardDetailView, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_FIXTURE: 'error.jsonl', FAKE_CLAUDE_DELAY_MS: '0' });
});

afterAll(async () => {
  await booted.app.close();
});

const post = (path: string, body?: unknown) =>
  fetch(`${booted.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 300; i += 1) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`never reached the expected state: ${JSON.stringify(await read()).slice(0, 600)}`);
}

const card = async (id: string) => (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
const trace = async (id: string) => (await (await fetch(`${booted.url}/cards/${id}/trace`)).json()) as TraceEntryView[];
const drafted = (id: string, count: number) =>
  until(
    () => trace(id),
    (entries) => entries.filter((e) => e.type === 'send_back.drafted').length === count,
  );

const COMMENT = 'You were stopped by a server restart. Build what was decided: variant A, drafted when the task fails.';

describe('send-back drafts', () => {
  it('suggests the comment to send a failed task back with, and writes a new one when it fails again', async () => {
    const created = (await (await post('/cards', { title: 'Add a route', goal: 'Add GET /hello' })).json()) as {
      id: string;
    };
    await post(`/cards/${created.id}/ready`);

    await drafted(created.id, 1);
    const failed = await card(created.id);
    expect(failed.column).toBe('needs_review');
    expect(failed.review?.sendBackDraft).toMatchObject({ status: 'written', comment: COMMENT, costUsd: 0.031 });

    expect((await post(`/cards/${created.id}/reject`, { comment: COMMENT })).status).toBe(200);
    const entries = await drafted(created.id, 2);
    expect(entries.filter((e) => e.type === 'send_back.draft_requested')).toHaveLength(2);
    const again = await until(
      () => card(created.id),
      (c) => c.review?.sendBackDraft?.status === 'written',
    );
    expect(again.review?.sendBackDraft?.id).not.toBe(failed.review?.sendBackDraft?.id);
  });
});
