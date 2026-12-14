import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardSummaryView } from '@agent-board/events';
import { rawGet, rawRequest } from '../../test-support/http-client.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { FOREIGN_HOST_MESSAGE, refuseForeignHosts } from './host-check.js';

/** The hash of `right one`, made by `npm run board:password`. */
const HASH = 'scrypt:32768:8:1:nYFu0BjCRlIL9aZtPMMCzw:HxwSQ9T-TvdnLyhZjfM765fkW1dZol6Yd8sWsKlgejw';

describe(refuseForeignHosts.name, () => {
  let booted: BootedApp;
  let cardId: string;

  beforeAll(async () => {
    booted = await bootApp();
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Host check', goal: 'Nothing' }),
    });
    cardId = ((await response.json()) as CardSummaryView).id;
  });

  afterAll(async () => {
    await booted.app.close();
  });

  const refused = { status: 403, body: JSON.stringify({ statusCode: 403, message: FOREIGN_HOST_MESSAGE }) };

  it('refuses a page whose own name points at this machine (DNS rebinding)', async () => {
    expect(await rawGet(`${booted.url}/cards`, { host: 'evil.example:4311' })).toEqual(refused);
  });

  it('refuses a rebinding page that calls the server directly and claims a local forwarded host', async () => {
    const answer = await rawGet(`${booted.url}/cards`, { host: 'evil.example:4311', 'x-forwarded-host': 'localhost' });
    expect(answer).toEqual(refused);
  });

  it('refuses a rebinding page that comes through the board, which forwards the foreign host', async () => {
    const answer = await rawGet(`${booted.url}/cards`, { host: 'localhost', 'x-forwarded-host': 'evil.example' });
    expect(answer).toEqual(refused);
  });

  it('refuses a card’s live stream to a foreign host', async () => {
    expect(await rawGet(`${booted.url}/cards/${cardId}/live`, { host: 'evil.example' })).toEqual(refused);
  });

  it('answers requests sent to this machine, directly or through the board', async () => {
    expect((await rawGet(`${booted.url}/cards`, { host: 'localhost:4311' })).status).toBe(200);
    const forwarded = await rawGet(`${booted.url}/cards`, { host: '127.0.0.1', 'x-forwarded-host': 'localhost:4310' });
    expect(forwarded.status).toBe(200);
    const live = await rawGet(`${booted.url}/cards/${cardId}/live`, { host: 'localhost:4311' });
    expect(live.status).toBe(200);
  });
});

describe('the remote host', () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp({ AGENT_BOARD_REMOTE_HOST: 'mac.tail.ts.net', AGENT_BOARD_PASSWORD_HASH: HASH });
  });

  afterAll(async () => {
    await booted.app.close();
    delete process.env['AGENT_BOARD_REMOTE_HOST'];
    delete process.env['AGENT_BOARD_PASSWORD_HASH'];
  });

  it('is answered, with a login, when remote access is on, and other hosts are still refused', async () => {
    const login = await rawRequest(`${booted.url}/login`, { method: 'POST', json: { password: 'right one' } });
    const cookie = (login.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '';
    const remote = await rawGet(`${booted.url}/cards`, {
      host: '127.0.0.1',
      'x-forwarded-host': 'mac.tail.ts.net',
      cookie,
    });
    expect(remote.status).toBe(200);
    expect((await rawGet(`${booted.url}/cards`, { host: 'evil.example', cookie })).status).toBe(403);
  });
});

describe('a remote host without a password hash', () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp({ AGENT_BOARD_REMOTE_HOST: 'mac.tail.ts.net' });
  });

  afterAll(async () => {
    await booted.app.close();
    delete process.env['AGENT_BOARD_REMOTE_HOST'];
  });

  it('is refused like any other host, as remote access is off', async () => {
    const remote = await rawGet(`${booted.url}/cards`, { host: '127.0.0.1', 'x-forwarded-host': 'mac.tail.ts.net' });
    expect(remote.status).toBe(403);
  });
});
