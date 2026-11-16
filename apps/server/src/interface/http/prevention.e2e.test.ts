// Prevention cards end to end: a task fails on its turn limit, the fake claude analyses it in a checkout of main
// (answering with the worked example), and the server makes Backlog cards linked to the failed card.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CardDetailView, CardTileView, TaskId, TraceEntryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_FIXTURE: 'error.jsonl', FAKE_CLAUDE_DELAY_MS: '0' });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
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
const cards = async () => (await (await fetch(`${booted.url}/cards`)).json()) as CardTileView[];
const trace = async (id: string) => (await (await fetch(`${booted.url}/cards/${id}/trace`)).json()) as TraceEntryView[];
const preventionCards = async () => (await cards()).filter((c) => c.origin?.kind === 'prevention');

async function startCard(title: string): Promise<string> {
  const created = (await (await post('/cards', { title, goal: 'Check the board in a browser' })).json()) as {
    id: string;
  };
  await post(`/cards/${created.id}/ready`);
  return created.id;
}

const stoppedForReview = (id: string) =>
  until(
    () => card(id),
    (c) => c.column === 'needs_review',
  );

/** Waits until the card stops and its failure analyses are all finished. */
const analysed = (id: string) =>
  until(
    () => card(id),
    (c) => c.column === 'needs_review' && (c.preventions ?? []).every((p) => p.status !== 'analysing'),
  );

/** A prevention card: in Backlog with the build chain, naming the failed card and task, its goal ending with the proof rule. */
async function expectPreventionCard(
  made: { cardId: string; key: string },
  failed: { cardId: string; taskId: TaskId | undefined },
): Promise<void> {
  const prevention = await card(made.cardId);
  expect(prevention).toMatchObject({
    column: 'backlog',
    prevention: { ...failed, cardTitle: 'Check the upload page', key: made.key },
  });
  expect(prevention.tasks.map((t) => t.agent)).toContain('builder');
  expect(prevention.goal).toContain(`Made by the failure analysis of task ${String(failed.taskId)}`);
  expect(prevention.goal).toContain('Pass `npm run check:full`.');
}

function only<T>(items: readonly T[] | undefined): T {
  if (items?.length !== 1 || items[0] === undefined) throw new Error(`expected one item: ${JSON.stringify(items)}`);
  return items[0];
}

describe('prevention cards', () => {
  it('turns a turn-limit failure into at most 3 Backlog cards, linked both ways, and records the dropped ideas', async () => {
    const id = await startCard('Check the upload page');
    const failed = await until(
      () => card(id),
      (c) => c.preventions?.[0]?.status === 'done',
    );
    const analysis = only(failed.preventions);
    const taskId = failed.tasks[0]?.id;
    expect(analysis).toMatchObject({ taskId, status: 'done', costUsd: 0.42 });
    expect(analysis.made.map((m) => [m.key, m.column])).toEqual([
      ['checker-browser-one-origin', 'backlog'],
      ['checker-role-file-inputs', 'backlog'],
      ['sandbox-background-servers', 'backlog'],
    ]);
    expect(analysis.dropped.map((d) => [d.key, d.why])).toEqual([
      ['checker-allow-run-code', expect.stringContaining('Denied on purpose')],
      ['checker-tasks-browser-only', 'Over the cap of 3 cards per failure'],
    ]);

    for (const made of analysis.made) await expectPreventionCard(made, { cardId: id, taskId });
    const tiles = await preventionCards();
    expect(tiles.map((t) => t.origin)).toEqual(analysis.made.map((m) => ({ kind: 'prevention', label: m.key })));
    const manual = await card(only(analysis.made.slice(1, 2)).cardId);
    expect(manual.goal).toContain('The cause cannot be replayed in a test');

    const texts = (await trace(id)).map((e) => e.text).join('\n');
    expect(texts).toMatch(/failure analysis/i);
  });

  it('runs no second analysis when the same task fails again after a reject', async () => {
    const id = await startCard('Check the settings page');
    await until(
      () => card(id),
      (c) => c.preventions?.[0]?.status === 'done',
    );
    const before = (await preventionCards()).length;
    const failures = async () => (await trace(id)).filter((e) => e.text.startsWith('Failed: turn limit')).length;
    expect(await failures()).toBe(1);

    await post(`/cards/${id}/reject`, { comment: 'Try again' });
    await until(
      () => card(id),
      (c) => c.column === 'running',
    );
    const again = await analysed(id);

    expect(again.preventions).toHaveLength(1);
    expect(await failures()).toBe(2);
    expect((await preventionCards()).length).toBe(before);
  });

  it('makes none for a failure on a prevention card (the loop guard)', async () => {
    const [made] = await preventionCards();
    if (!made) throw new Error('no prevention card to start');
    await post(`/cards/${made.id}/ready`);
    const failed = await analysed(made.id);
    expect(failed.review).toMatchObject({ reason: 'task_failed' });
    expect(failed.preventions ?? []).toEqual([]);
  });

  it('makes none when the user stops the task', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const id = await startCard('Check the login page');
    await until(
      () => card(id),
      (c) => c.column === 'running' && c.sessionLines.length > 0,
    );
    await post(`/cards/${id}/kill`);
    const stopped = await stoppedForReview(id);
    expect(stopped.tasks[0]?.failure?.kind).toBe('stopped_by_user');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await card(id)).preventions ?? []).toEqual([]);
  });
});
