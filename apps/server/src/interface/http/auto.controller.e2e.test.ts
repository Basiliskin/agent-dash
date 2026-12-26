// Auto through HTTP, with the real wiring, timer and fake `claude`: a finished card is approved by the server on its
// own five seconds after it stops, or at once with Send now, and not at all after Undo.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AutoBoardView, CardDetailView, CardSummaryView, TraceEntryView } from '@agent-board/events';
import { AutoController } from './auto.controller.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0', FAKE_CLAUDE_COMMIT: '1' }, { auto: true });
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

async function auto(): Promise<AutoBoardView> {
  return (await (await fetch(`${booted.url}/auto`)).json()) as AutoBoardView;
}

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, tries = 200): Promise<T> {
  for (let i = 0; i < tries; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('never reached the expected state');
}

/** A new builder card moved to Ready, once Auto's reply waits on it. */
async function stoppedCard(): Promise<string> {
  const made = (await (await send('POST', '/cards', { title: 'Add hello', goal: 'Add GET /hello' })).json()) as {
    id: string;
  };
  await send('POST', `/cards/${made.id}/ready`);
  await until(auto, (view) => view.cards[made.id]?.pending !== undefined);
  return made.id;
}

async function card(id: string): Promise<CardDetailView> {
  return (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
}

async function trace(id: string): Promise<string[]> {
  return ((await (await fetch(`${booted.url}/cards/${id}/trace`)).json()) as TraceEntryView[]).map((e) => e.text);
}

describe(AutoController.name, () => {
  it('approves a finished card by itself once its wait is over, with no board open', async () => {
    const id = await stoppedCard();
    expect((await auto()).cards[id]).toMatchObject({ on: true, pending: { reply: 'Approve' } });
    const done = await until(
      () => card(id),
      (c) => c.column === 'done',
      200,
    );
    expect(done.column).toBe('done');
    expect(await trace(id)).toContain('Auto: Approved');
  }, 20_000);

  it('sends the reply at once on Send now, and keeps the stop for the user after Undo', async () => {
    const sent = await stoppedCard();
    const now = (await (await send('POST', `/cards/${sent}/auto/send`)).json()) as AutoBoardView;
    expect(now.cards[sent]).toEqual({ on: true });
    expect((await card(sent)).column).toBe('done');

    const kept = await stoppedCard();
    const undone = (await (await send('POST', `/cards/${kept}/auto/undo`)).json()) as AutoBoardView;
    expect(undone.cards[kept]).toEqual({ on: true, held: 'You pressed Undo' });
    expect((await card(kept)).column).toBe('needs_review');
    expect(await trace(kept)).toContain('Undid Auto’s reply: Approve');
    expect((await send('POST', `/cards/${kept}/auto/undo`)).status).toBe(409);
    expect((await send('POST', `/cards/${kept}/auto/send`)).status).toBe(409);
  });

  it('sets a card’s own switch, or makes it follow Settings, and turns Auto off in Settings', async () => {
    const id = ((await (await send('POST', '/cards', { title: 'Later', goal: 'Later' })).json()) as CardSummaryView).id;
    const own = (await (await send('PUT', `/cards/${id}/auto`, { auto: false })).json()) as AutoBoardView;
    expect(own.cards[id]).toEqual({ on: false, own: false });
    const follows = (await (await send('PUT', `/cards/${id}/auto`, { auto: null })).json()) as AutoBoardView;
    expect(follows.cards[id]).toEqual({ on: true });
    const off = (await (await send('PUT', '/auto', { on: false })).json()) as AutoBoardView;
    expect(off.on).toBe(false);
    expect(off.cards[id]).toEqual({ on: false });
    expect((await auto()).on).toBe(false);
  });

  it('turns a card’s Auto merge on and off, and refuses it for general work', async () => {
    const made = await send('POST', '/cards', { title: 'Merge me', goal: 'M', autoMerge: true });
    const id = ((await made.json()) as CardSummaryView).id;
    expect((await auto()).cards[id]).toMatchObject({ autoMerge: true });
    const off = (await (await send('PUT', `/cards/${id}/auto-merge`, { on: false })).json()) as AutoBoardView;
    expect(off.cards[id]).not.toHaveProperty('autoMerge');
    expect((await send('PUT', `/cards/${id}/auto-merge`, { on: 'yes' })).status).toBe(400);
    const general = await send('POST', '/cards', { title: 'G', goal: 'G', work: 'general', autoMerge: true });
    expect(general.status).toBe(409);
  });

  it('refuses a bad switch and an unknown card', async () => {
    expect((await send('PUT', '/auto', { on: 1 })).status).toBe(400);
    expect((await send('PUT', '/cards/nope/auto', { auto: true })).status).toBe(404);
    const id = ((await (await send('POST', '/cards', { title: 'X', goal: 'X' })).json()) as CardSummaryView).id;
    expect((await send('PUT', `/cards/${id}/auto`, { auto: 'yes' })).status).toBe(400);
  });
});
