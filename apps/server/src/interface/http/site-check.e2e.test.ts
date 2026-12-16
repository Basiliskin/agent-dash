import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardSummaryView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { CROSS_SITE_MESSAGE, refuseCrossSiteWrites } from './site-check.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp();
  // The case that matters: the project starts the cards you add at once, so a card made from another site would run.
  const projects = (await (await fetch(`${booted.url}/projects`)).json()) as
    { projects: { id: string }[] } | { id: string }[];
  const id = (Array.isArray(projects) ? projects : projects.projects)[0]?.id ?? '';
  const saved = await fetch(`${booted.url}/projects/${id}/ready-at-once`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ readyAtOnce: ['own', 'issue'] }),
  });
  expect(saved.ok).toBe(true);
});

afterAll(async () => {
  await booted.app.close();
});

async function cardTitles(): Promise<string[]> {
  return ((await (await fetch(`${booted.url}/cards`)).json()) as CardSummaryView[]).map((card) => card.title);
}

const refused = { status: 403, body: { statusCode: 403, message: CROSS_SITE_MESSAGE } };

describe(refuseCrossSiteWrites.name, () => {
  it('refuses a form another site posts to make a card, and makes none', async () => {
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'title=pwn&goal=attacker+goal&agent=builder',
    });
    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual(refused);
    expect(await cardTitles()).not.toContain('pwn');
  });

  it('refuses a write from an older browser that names the other site only in Origin', async () => {
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'pwn json', goal: 'attacker goal' }),
    });
    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual(refused);
    expect(await cardTitles()).not.toContain('pwn json');
  });

  it('never reads a form-encoded body, even from a caller that sends neither header', async () => {
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'title=form&goal=form+goal',
    });
    expect(response.status).toBe(400);
    expect(await cardTitles()).not.toContain('form');
  });

  it('takes a card from the board’s own page, which is same-origin, and starts it as the project says', async () => {
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: {
        origin: 'http://localhost:4310',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ title: 'Mine', goal: 'Something' }),
    });
    expect(response.status).toBe(201);
    expect(((await response.json()) as CardSummaryView).column).toBe('ready');
  });

  it('still answers reads a page on another site causes', async () => {
    const response = await fetch(`${booted.url}/cards`, { headers: { 'sec-fetch-site': 'cross-site' } });
    expect(response.status).toBe(200);
  });
});
