// The card cost limit, with the real wiring and a fake `claude` whose session costs more than the card may spend.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardDetailView, CardSummaryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ AGENT_BOARD_CARD_COST_LIMIT_USD: '0.001' });
});

afterAll(async () => {
  await booted.app.close();
});

async function post(path: string, body: object = {}): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function inReview(id: string): Promise<CardDetailView> {
  for (let i = 0; i < 200; i += 1) {
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    if (card.column === 'needs_review') return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached Needs review`);
}

describe('card cost limit', () => {
  it('fails the task once the card spends past its limit, and refuses to run it again', async () => {
    const { id } = (await (await post('/cards', { title: 'Costly', goal: 'Spend' })).json()) as CardSummaryView;
    await post(`/cards/${id}/ready`);

    const card = await inReview(id);

    expect(card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'cost_limit', limitUsd: 0.001 } });
    expect(card).toMatchObject({ costLimitUsd: 0.001 });
    const rejected = await post(`/cards/${id}/reject`, { comment: 'Try again' });
    expect(rejected.status).toBe(409);
  });

  it('lets a send-back run again once the user raises the card’s own limit, and records it', async () => {
    const { id } = (await (await post('/cards', { title: 'Raised', goal: 'Spend' })).json()) as CardSummaryView;
    await post(`/cards/${id}/ready`);
    await inReview(id);

    expect((await post(`/cards/${id}/cost-limit`, { limitUsd: 'lots' })).status).toBe(400);
    expect((await post(`/cards/${id}/cost-limit`, { limitUsd: 0.0005 })).status).toBe(409);
    expect((await post(`/cards/${id}/cost-limit`, { limitUsd: 100 })).status).toBe(200);
    const card = (await (await fetch(`${booted.url}/cards/${id}`)).json()) as CardDetailView;
    expect(card.costLimitUsd).toBe(100);
    expect((await post(`/cards/${id}/reject`, { comment: 'Try again' })).status).toBe(200);
    const trace = (await (await fetch(`${booted.url}/cards/${id}/trace`)).json()) as { type: string; text: string }[];
    expect(trace.find((e) => e.type === 'card.cost_limit_raised')?.text).toBe(
      "Raised the card's cost limit from $0.00 to $100.00",
    );
  });
});
