import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import type { CardDetailView, CardSummaryView, LiveItem } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { CardsController, DEFAULT_REPO_PATH } from './cards.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '40' });
});

afterAll(async () => {
  await booted.app.close();
});

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createCard(title = 'Add hello route'): Promise<CardSummaryView> {
  const response = await send('POST', '/cards', { title, goal: 'Add GET /hello' });
  expect(response.status).toBe(201);
  return (await response.json()) as CardSummaryView;
}

async function waitForReview(id: string): Promise<CardDetailView> {
  for (let i = 0; i < 100; i += 1) {
    const card = (await (await send('GET', `/cards/${id}`)).json()) as CardDetailView;
    if (card.column === 'needs_review') return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('card never reached Needs review');
}

/** Collects live items from the card's SSE stream until `until` returns true. */
async function watch(
  id: string,
  until: (items: LiveItem[]) => boolean,
  act: () => Promise<unknown>,
): Promise<LiveItem[]> {
  const controller = new AbortController();
  const response = await fetch(`${booted.url}/cards/${id}/live`, { signal: controller.signal });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  if (!response.body) throw new Error('no stream body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const items: LiveItem[] = [];
  void act();
  let buffer = '';
  while (!until(items)) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const data = frame.split('\n').find((l) => l.startsWith('data: '));
      if (data) items.push(JSON.parse(data.slice(6)) as LiveItem);
    }
  }
  controller.abort();
  return items;
}

describe(CardsController.name, () => {
  it('creates a card in Backlog on the default repo and lists it on the board', async () => {
    const card = await createCard('Listed card');
    expect(card.column).toBe('backlog');
    const board = (await (await send('GET', '/cards')).json()) as CardSummaryView[];
    expect(board).toContainEqual(card);
    const detail = (await (await send('GET', `/cards/${card.id}`)).json()) as CardDetailView;
    expect(detail.repoPath).toBe(booted.app.get<string>(DEFAULT_REPO_PATH));
    expect(detail.tasks).toMatchObject([{ agent: 'builder', status: 'pending' }]);
  });

  it('runs the card’s task when it moves to Ready and streams the session live until review', async () => {
    const card = await createCard();
    const items = await watch(
      card.id,
      (seen) => seen.some((i) => i.type === 'card_changed' && i.column === 'needs_review'),
      () => send('POST', `/cards/${card.id}/ready`),
    );

    const columns = items.flatMap((i) => (i.type === 'card_changed' ? [i.column] : []));
    expect(columns).toEqual(['ready', 'running', 'needs_review']);
    const kinds = items.flatMap((i) => (i.type === 'session_lines' ? i.lines.map((l) => l.kind) : []));
    expect(kinds).toEqual([
      'init',
      'assistant_text',
      'tool_call',
      'tool_result',
      'tool_call',
      'tool_result',
      'rate_limit',
      'result',
    ]);

    const detail = await waitForReview(card.id);
    expect(detail.sessionLines).toHaveLength(kinds.length);
    expect(detail.tasks[0]).toMatchObject({ status: 'done', branch: `task/${detail.tasks[0]?.id ?? ''}` });
    expect(detail.tasks[0]?.handoffNote?.risks).toBe('None known.');
    const branches = execFileSync('git', ['branch', '--list', 'task/*'], { cwd: booted.repo, encoding: 'utf8' });
    expect(branches).toContain(`task/${detail.tasks[0]?.id ?? ''}`);
  });

  it('answers 409 when the card is not in Backlog and 404 when there is no such card', async () => {
    const card = await createCard();
    expect((await send('POST', `/cards/${card.id}/ready`)).status).toBe(200);
    const again = await send('POST', `/cards/${card.id}/ready`);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ message: expect.stringContaining('not backlog') as unknown });
    expect((await send('GET', '/cards/nope')).status).toBe(404);
    expect((await send('POST', '/cards/nope/ready')).status).toBe(404);
    await waitForReview(card.id);
  });

  it('answers 400 for a card without a goal', async () => {
    const response = await send('POST', '/cards', { title: 'No goal' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: 'goal is required' });
  });
});
