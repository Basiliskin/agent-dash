// A question round end to end: the agent asks, the card stops for the user's answers, and the answers continue
// the same session, which then finishes the chain.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardDetailView, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_FIXTURE: 'questions.jsonl', FAKE_CLAUDE_RESUME_FIXTURE: 'success.jsonl' });
});

afterAll(async () => {
  await booted.app.close();
});

async function post(path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function inReview(id: string, reason: string): Promise<CardDetailView> {
  for (let i = 0; i < 300; i += 1) {
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    if (card.column === 'needs_review' && card.review?.reason === reason) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never stopped for ${reason}`);
}

async function asking(title: string): Promise<CardDetailView> {
  const created = (await (await post('/cards', { title, goal: 'Add GET /hello' })).json()) as CardSummaryView;
  await post(`/cards/${created.id}/ready`);
  return inReview(created.id, 'questions');
}

describe('a task whose agent asks questions', () => {
  it('stops the card with the questions, and the answers finish the task in the same session', async () => {
    const card = await asking('Hello');
    expect(card.review?.summary).toBe('builder asks 2 questions');
    expect(card.tasks[0]).toMatchObject({ status: 'asking', questions: [{ recommended: 'Yes, JSON.' }, {}] });

    const refused = await post(`/cards/${card.id}/approve`);
    expect(refused.status).toBe(409);

    const answered = await post(`/cards/${card.id}/answers`, { answers: ['Yes, JSON.', 'No.'] });
    expect(answered.status).toBe(200);
    expect(((await answered.json()) as CardSummaryView).column).toBe('running');

    const finished = await inReview(card.id, 'chain_finished');
    expect(finished.tasks[0]).toMatchObject({ status: 'done' });
    expect(finished.tasks[0]).not.toHaveProperty('questions');
    const trace = (await (await fetch(`${booted.url}/cards/${card.id}/trace`)).json()) as TraceEntryView[];
    expect(trace.map((e) => e.text)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Asked you: Should GET \/hello answer in JSON\?/) as string,
        expect.stringMatching(/^You answered: 1\./) as string,
        'Went on with your answers',
      ]),
    );
  });

  it('refuses answers that do not match the questions, and a body without answers', async () => {
    const card = await asking('Wrong');
    expect((await post(`/cards/${card.id}/answers`, { answers: ['Only one'] })).status).toBe(409);
    expect((await post(`/cards/${card.id}/answers`, {})).status).toBe(400);
  });

  it('can be killed while it waits, leaving a failed task to send back', async () => {
    const card = await asking('Stop');
    expect((await post(`/cards/${card.id}/kill`)).status).toBe(200);
    const stopped = await inReview(card.id, 'task_failed');
    expect(stopped.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'stopped_by_user' } });
  });
});
