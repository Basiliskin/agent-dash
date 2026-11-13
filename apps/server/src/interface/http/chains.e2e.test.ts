// Chains end to end: a template's tasks run one after another, plan edits wait for approval, and a
// rejection goes back to the builder before the reviewer runs again.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import type { CardDetailView, CardSummaryView, LessonView, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '10' });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function getCard(id: string): Promise<CardDetailView> {
  return (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
}

async function waitFor(id: string, until: (card: CardDetailView) => boolean): Promise<CardDetailView> {
  for (let i = 0; i < 300; i += 1) {
    const card = await getCard(id);
    if (until(card)) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached the expected state`);
}

const statuses = (card: CardDetailView): string => card.tasks.map((t) => `${t.agent}:${t.status}`).join(' ');

async function startedChain(): Promise<CardSummaryView> {
  const response = await send('POST', '/cards', { title: 'Hello', goal: 'Add GET /hello', template: 'build' });
  expect(response.status).toBe(201);
  const card = (await response.json()) as CardSummaryView;
  await send('POST', `/cards/${card.id}/ready`);
  return card;
}

describe('a chain card', () => {
  it('runs its template’s tasks in order, each on a branch from the one before, then stops for review', async () => {
    vi.stubEnv('FAKE_CLAUDE_COMMIT', '1');
    const card = await startedChain();
    expect(card.chain.map((s) => s.agent)).toEqual(['builder', 'reviewer']);

    const done = await waitFor(card.id, (c) => c.column === 'needs_review');

    expect(statuses(done)).toBe('builder:done reviewer:done');
    const [builder, reviewer] = done.tasks;
    const count = execFileSync(
      'git',
      ['rev-list', '--count', `${String(builder?.branch)}..${String(reviewer?.branch)}`],
      {
        cwd: booted.repo,
        encoding: 'utf8',
      },
    );
    expect(count.trim()).toBe('1');

    const trace = (await (await fetch(`${booted.url}/cards/${card.id}/trace`)).json()) as TraceEntryView[];
    expect(trace.filter((e) => e.type === 'task.started').map((e) => e.agent)).toEqual(['builder', 'reviewer']);
    expect(trace.filter((e) => e.type === 'session.result')).toMatchObject([
      { agent: 'builder', turns: 4, costUsd: 0.12 },
      { agent: 'reviewer', turns: 4, costUsd: 0.12 },
    ]);
  });

  it('sends a rejection to the builder, then runs the reviewer again', async () => {
    const card = await startedChain();
    const first = await waitFor(card.id, (c) => c.column === 'needs_review');

    await send('POST', `/cards/${card.id}/reject`, { comment: 'Handle errors too' });

    const again = await waitFor(
      card.id,
      (c) => c.column === 'needs_review' && c.sessionLines.length > first.sessionLines.length * 1.5,
    );
    expect(statuses(again)).toBe('builder:done reviewer:done');
    const trace = (await (await fetch(`${booted.url}/cards/${card.id}/trace`)).json()) as TraceEntryView[];
    expect(trace.map((e) => e.type)).toContain('task.requeued');
    expect(trace.filter((e) => e.type === 'task.started').map((e) => e.agent)).toEqual([
      'builder',
      'reviewer',
      'reviewer',
    ]);
  });

  it('asks for a lesson for the builder when a rejection goes back to it', async () => {
    const card = await startedChain();
    const inReview = await waitFor(card.id, (c) => c.column === 'needs_review');
    expect(inReview.rejectsTo).toBe('builder');

    await send('POST', `/cards/${card.id}/reject`, { comment: 'Run the tests first', lesson: true });

    const lessons = (await (await fetch(`${booted.url}/lessons`)).json()) as LessonView[];
    expect(lessons.filter((l) => l.cardId === card.id)).toMatchObject([
      { agent: 'builder', cardTitle: 'Hello', comment: 'Run the tests first', status: 'drafting' },
    ]);
    const trace = (await (await fetch(`${booted.url}/cards/${card.id}/trace`)).json()) as TraceEntryView[];
    expect(trace.map((e) => e.text)).toContain('Asked for a lesson for builder');
    await waitFor(card.id, (c) => c.column === 'needs_review');
    const drafted = (await (await fetch(`${booted.url}/lessons`)).json()) as LessonView[];
    expect(drafted.find((l) => l.cardId === card.id)).toMatchObject({
      status: 'proposed',
      draft: { kind: 'proposed', why: 'Run the tests before writing the handoff note.', costUsd: 0.0042 },
    });
  });

  it('stops for plan edits, then applies them and continues when approved', async () => {
    vi.stubEnv('FAKE_CLAUDE_FIXTURE', 'plan-edits.jsonl');
    const card = await startedChain();
    const proposed = await waitFor(card.id, (c) => c.column === 'needs_review');
    expect(proposed.proposal).toMatchObject({
      agent: 'builder',
      edits: [{ description: 'Add builder: Write the docs, after task 1 (builder: Build the change)' }],
    });
    vi.stubEnv('FAKE_CLAUDE_FIXTURE', 'success.jsonl');

    const response = await send('POST', `/cards/${card.id}/approve`);

    expect(((await response.json()) as CardSummaryView).column).toBe('running');
    const done = await waitFor(
      card.id,
      (c) => c.column === 'needs_review' && c.tasks.every((t) => t.status === 'done'),
    );
    expect(statuses(done)).toBe('builder:done builder:done reviewer:done');
    expect(done).not.toHaveProperty('proposal');
  });

  it('answers 400 for an unknown template, and for a template together with an agent', async () => {
    const unknown = await send('POST', '/cards', { title: 'T', goal: 'G', template: 'nope' });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ message: 'There is no template named nope' });
    const both = await send('POST', '/cards', { title: 'T', goal: 'G', template: 'build', agent: 'builder' });
    expect(both.status).toBe(400);
  });
});
