import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawRequest } from '../../test-support/http-client.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { LOGIN_NEEDED_MESSAGE, LOGIN_PATH, requireLogin, WRONG_PASSWORD_MESSAGE } from './login-check.js';

const REMOTE = 'mac.tail.ts.net';
/** The hash of `right one`, made by `npm run board:password`. */
const HASH = 'scrypt:32768:8:1:nYFu0BjCRlIL9aZtPMMCzw:HxwSQ9T-TvdnLyhZjfM765fkW1dZol6Yd8sWsKlgejw';
const DAY = 24 * 60 * 60 * 1000;
/** A request from a phone: through `tailscale serve`, which names the client, then the board's forwarding. */
const PHONE = { host: '127.0.0.1', 'x-forwarded-host': REMOTE, 'x-forwarded-for': '100.64.0.2' };

describe(requireLogin.name, () => {
  let booted: BootedApp;
  let clock = Date.now();

  beforeAll(async () => {
    booted = await bootApp({ AGENT_BOARD_REMOTE_HOST: REMOTE, AGENT_BOARD_PASSWORD_HASH: HASH }, { now: () => clock });
  });

  afterAll(async () => {
    await booted.app.close();
    delete process.env['AGENT_BOARD_REMOTE_HOST'];
    delete process.env['AGENT_BOARD_PASSWORD_HASH'];
  });

  const get = (path: string, headers: Record<string, string>) => rawRequest(`${booted.url}${path}`, { headers });
  const logIn = (password: unknown) =>
    rawRequest(`${booted.url}${LOGIN_PATH}`, { method: 'POST', headers: PHONE, json: { password } });
  const loginNeeded = { statusCode: 401, message: LOGIN_NEEDED_MESSAGE };

  async function cookieFromLogin(): Promise<string> {
    const answer = await logIn('right one');
    expect(answer.status).toBe(204);
    return (answer.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '';
  }

  it('leaves requests on this machine open, directly or through the board', async () => {
    const direct = await get('/cards', { host: 'localhost:4311' });
    expect(direct.status).toBe(200);
    expect(direct.headers['set-cookie']).toBeUndefined();
    expect((await get('/cards', { host: '127.0.0.1', 'x-forwarded-host': 'localhost:4310' })).status).toBe(200);
  });

  it('refuses the remote host without a login, the live stream included', async () => {
    const answer = await get('/cards', PHONE);
    expect(answer.status).toBe(401);
    expect(JSON.parse(answer.body)).toEqual(loginNeeded);
    expect((await get('/cards', { host: `${REMOTE}:443` })).status).toBe(401);
    expect((await get('/cards/any/live', PHONE)).status).toBe(401);
  });

  it('refuses another device that names this machine through tailscale serve (Host: localhost)', async () => {
    const answer = await get('/cards', {
      host: '127.0.0.1:4311',
      'x-forwarded-host': 'localhost',
      'x-forwarded-for': '100.64.0.2',
    });
    expect(answer.status).toBe(401);
  });

  it('logs in with the right password, setting a cookie that lasts 30 days and only travels over HTTPS', async () => {
    const answer = await logIn('right one');
    expect(answer.status).toBe(204);
    expect(answer.headers['set-cookie']).toEqual([
      expect.stringMatching(/^board_session=\d+\.[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/),
    ]);
  });

  it('lets a logged-in phone use the board, renewing its cookie each time', async () => {
    const cookie = await cookieFromLogin();
    clock += DAY;
    const answer = await get('/cards', { ...PHONE, cookie: `other=1; ${cookie}` });
    expect(answer.status).toBe(200);
    const renewed = answer.headers['set-cookie']?.[0] ?? '';
    expect(renewed).toMatch(/^board_session=/);
    expect(renewed.split(';')[0]).not.toBe(cookie);
  });

  it('refuses a cookie that was changed or has expired', async () => {
    const cookie = await cookieFromLogin();
    const [name, value = ''] = cookie.split('=');
    const [expiry = '', signature] = value.split('.');
    const later = `${name ?? ''}=${String(Number(expiry) + DAY)}.${signature ?? ''}`;
    expect((await get('/cards', { ...PHONE, cookie: later })).status).toBe(401);
    clock += 31 * DAY;
    expect((await get('/cards', { ...PHONE, cookie })).status).toBe(401);
  });

  it('asks for the password when the body has none, without counting a failure', async () => {
    const answer = await logIn(undefined);
    expect(answer.status).toBe(400);
  });

  it('makes logins wait after five wrong passwords in a row, then lets the right one in once the wait is over', async () => {
    for (let i = 0; i < 5; i++) {
      const answer = await logIn('wrong');
      expect(answer.status).toBe(401);
      expect(JSON.parse(answer.body)).toEqual({ statusCode: 401, message: WRONG_PASSWORD_MESSAGE });
    }
    const waiting = await logIn('right one');
    expect(waiting.status).toBe(429);
    expect(waiting.headers['retry-after']).toBe('60');
    expect(JSON.parse(waiting.body)).toMatchObject({ message: 'Too many wrong passwords: try again in 1 minute.' });
    clock += 30_000;
    expect((await logIn('right one')).headers['retry-after']).toBe('30');
    clock += 30_001;
    expect((await logIn('right one')).status).toBe(204);
    expect((await logIn('wrong')).status).toBe(401);
  });

  it('checks guesses sent at once one after another, so none skips the wait', async () => {
    const answers = await Promise.all(Array.from({ length: 7 }, () => logIn('wrong')));
    expect(answers.map((a) => a.status).sort()).toEqual([401, 401, 401, 401, 429, 429, 429]);
  });
});
