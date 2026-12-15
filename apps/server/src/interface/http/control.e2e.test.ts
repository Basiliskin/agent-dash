// Pausing, resuming and killing a running task through the API, against a fake `claude` that keeps running.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, FleetView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
const record = join(mkdtempSync(join(tmpdir(), 'claude-rec-')), 'record.json');

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_HANG: '1', FAKE_CLAUDE_RECORD: record });
});

afterAll(async () => {
  await booted.app.close();
});

async function send(method: string, path: string): Promise<Response> {
  return fetch(`${booted.url}${path}`, { method, headers: { 'content-type': 'application/json' } });
}

async function waitFor(id: string, until: (card: CardDetailView) => boolean): Promise<CardDetailView> {
  for (let i = 0; i < 200; i += 1) {
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    if (until(card)) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached the expected state`);
}

const lastArgs = (): string[] => (JSON.parse(readFileSync(record, 'utf8')) as { args: string[] }).args;
const status = (card: CardDetailView): string | undefined => card.tasks[0]?.status;

async function runningCard(): Promise<CardDetailView> {
  const response = await fetch(`${booted.url}/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Hang', goal: 'Keep going' }),
  });
  const { id } = (await response.json()) as CardSummaryView;
  await send('POST', `/cards/${id}/ready`);
  return waitFor(id, (c) => status(c) === 'running' && c.sessionLines.length > 0);
}

describe('pause, resume and kill', () => {
  it('pauses a running task and resumes it in the same session', async () => {
    const card = await runningCard();

    const paused = (await (await send('POST', `/cards/${card.id}/pause`)).json()) as CardSummaryView;
    expect(paused.chain).toMatchObject([{ status: 'paused' }]);
    expect(paused.column).toBe('running');
    const fleet = (await (await fetch(`${booted.url}/fleet`)).json()) as FleetView;
    expect(fleet.tasks).toMatchObject([{ cardId: card.id, status: 'paused', agent: 'builder' }]);
    expect(fleet.capacity).toMatchObject({ running: 0 });
    const board = (await (await fetch(`${booted.url}/cards`)).json()) as CardSummaryView[];
    expect(board.find((c) => c.id === card.id)?.flag).toBe('paused');

    const resumed = (await (await send('POST', `/cards/${card.id}/resume`)).json()) as CardSummaryView;
    expect(resumed.chain).toMatchObject([{ status: 'running' }]);
    await waitFor(card.id, () => lastArgs().includes('--resume'));
    const args = lastArgs();
    expect(args[args.indexOf('--resume') + 1]).toEqual(expect.any(String));

    const killed = (await (await send('POST', `/cards/${card.id}/kill`)).json()) as CardSummaryView;
    expect(killed.column).toBe('needs_review');
    const detail = await waitFor(card.id, (c) => c.column === 'needs_review');
    expect(detail.tasks[0]?.failure).toEqual({ kind: 'stopped_by_user' });
  });

  it('discards a killed card: it moves to Done with nothing published, and can be archived', async () => {
    const card = await runningCard();
    await send('POST', `/cards/${card.id}/kill`);
    await waitFor(card.id, (c) => c.column === 'needs_review');

    const discarded = (await (await send('POST', `/cards/${card.id}/discard`)).json()) as CardSummaryView;
    expect(discarded.column).toBe('done');
    expect(discarded.chain).toMatchObject([{ status: 'failed', failure: 'stopped_by_user' }]);
    const detail = await waitFor(card.id, (c) => c.column === 'done');
    expect(detail.pullRequestUrl).toBeUndefined();
    expect((await send('POST', `/cards/${card.id}/discard`)).status).toBe(409);
    expect((await send('POST', `/cards/${card.id}/archive`)).status).toBe(200);
  });

  it('answers 409 for a card with nothing to pause, resume, kill or discard', async () => {
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Idle', goal: 'Wait' }),
    });
    const { id } = (await response.json()) as CardSummaryView;
    for (const action of ['pause', 'resume', 'kill', 'discard']) {
      expect((await send('POST', `/cards/${id}/${action}`)).status).toBe(409);
    }
  });
});
