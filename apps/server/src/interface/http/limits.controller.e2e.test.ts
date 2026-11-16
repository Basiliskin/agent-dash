// The Settings page's limits through HTTP, with the real wiring: defaults, an agent's own, and a task cost limit
// that fails a run of the fake `claude`, whose session costs more than it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardDetailView, CardSummaryView, LimitsView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { LimitsController } from './limits.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ AGENT_BOARD_MAX_TURNS: '70', AGENT_BOARD_TIME_LIMIT_MINUTES: '40' });
});

afterAll(async () => {
  await booted.app.close();
});

async function send(method: string, path: string, body: object = {}): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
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

describe(LimitsController.name, () => {
  it('shows the server’s defaults for every agent until the user sets any', async () => {
    const view = (await (await fetch(`${booted.url}/limits`)).json()) as LimitsView;
    expect(view.defaults.inForce).toEqual({
      maxTurns: { value: 70, source: 'server' },
      timeLimitMinutes: { value: 40, source: 'server' },
      taskCostUsd: { source: 'server' },
      cardCostUsd: { value: 5, source: 'server' },
    });
    expect(view.agents.map((a) => a.name)).toContain('builder');
  });

  it('saves the defaults and an agent’s own, which the agents list shows, and clears one with null', async () => {
    expect((await send('PUT', '/limits', { maxTurns: 60, cardCostUsd: 9 })).status).toBe(200);
    const saved = await send('PUT', '/limits/agents/reviewer', { timeLimitMinutes: 12, maxTurns: null });
    const view = (await saved.json()) as LimitsView;
    expect(view.agents.find((a) => a.name === 'reviewer')).toMatchObject({
      set: { timeLimitMinutes: 12 },
      inForce: { maxTurns: { value: 60, source: 'default' }, timeLimitMinutes: { value: 12, source: 'agent' } },
    });
    const agents = (await (await fetch(`${booted.url}/agents`)).json()) as { name: string; timeLimitMinutes: number }[];
    expect(agents.find((a) => a.name === 'reviewer')?.timeLimitMinutes).toBe(12);
  });

  it('refuses what is not a limit, a value that is not a number, a bad number, and an unknown agent', async () => {
    expect((await send('PUT', '/limits', { colour: 3 })).status).toBe(400);
    expect((await send('PUT', '/limits', { maxTurns: 'many' })).status).toBe(400);
    expect((await send('PUT', '/limits', { maxTurns: 0 })).status).toBe(409);
    expect((await send('PUT', '/limits/agents/builder', { cardCostUsd: 3 })).status).toBe(409);
    expect((await send('PUT', '/limits/agents/ghost', { maxTurns: 3 })).status).toBe(400);
  });

  it('fails a run that costs more than its agent’s task cost limit, and says so in the card', async () => {
    await send('PUT', '/limits/agents/builder', { taskCostUsd: 0.001 });
    const { id } = (await (await send('POST', '/cards', { title: 'Costly', goal: 'Spend' })).json()) as CardSummaryView;
    await send('POST', `/cards/${id}/ready`);

    const card = await inReview(id);

    expect(card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'task_cost_limit', limitUsd: 0.001 } });
    await send('PUT', '/limits/agents/builder', {});
  });
});
