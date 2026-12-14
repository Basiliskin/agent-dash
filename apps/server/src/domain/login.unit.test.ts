import { describe, expect, it } from 'vitest';
import {
  afterFailure,
  FREE_FAILURES,
  loginWaitMs,
  needsLogin,
  NO_FAILURES,
  readSessionCookie,
  SESSION_COOKIE,
  SESSION_MS,
  sessionCookieText,
  sessionCookieValue,
  setCookieHeader,
  signedText,
  type LoginWaits,
} from './login.js';

const REMOTE = 'mac.tail.ts.net';
const none = { host: undefined, forwardedHost: undefined, forwardedFor: undefined };

describe(needsLogin.name, () => {
  it('never asks when remote access is off', () => {
    expect(needsLogin({ ...none, remoteHost: undefined, host: REMOTE, forwardedFor: '100.64.0.2' })).toBe(false);
  });

  it('leaves requests on this machine open, directly or through the board', () => {
    expect(needsLogin({ ...none, remoteHost: REMOTE, host: 'localhost:4311' })).toBe(false);
    expect(needsLogin({ ...none, remoteHost: REMOTE, host: '127.0.0.1:4311', forwardedHost: 'localhost:4310' })).toBe(
      false,
    );
    expect(needsLogin({ ...none, remoteHost: REMOTE })).toBe(false);
  });

  it('asks when the request was sent to the remote host, in Host or any forwarded host, in any case', () => {
    expect(needsLogin({ ...none, remoteHost: REMOTE, host: 'MAC.tail.ts.net:443' })).toBe(true);
    expect(needsLogin({ ...none, remoteHost: REMOTE, host: '127.0.0.1', forwardedHost: `localhost, ${REMOTE}` })).toBe(
      true,
    );
  });

  it('asks when a proxy names the client, even for a local host (tailscale serve with Host: localhost)', () => {
    const bypass = { remoteHost: REMOTE, host: '127.0.0.1:4311', forwardedHost: 'localhost' };
    expect(needsLogin({ ...bypass, forwardedFor: '100.64.0.2' })).toBe(true);
  });
});

describe(sessionCookieValue.name, () => {
  it('finds the session cookie among others, the first when there are several', () => {
    expect(sessionCookieValue('a=1; board_session=abc.def ; b=2')).toBe('abc.def');
    expect(sessionCookieValue('board_session=one; board_session=two')).toBe('one');
    expect(sessionCookieValue('board_session=')).toBe('');
  });

  it('finds nothing without one', () => {
    expect(sessionCookieValue(undefined)).toBeUndefined();
    expect(sessionCookieValue('')).toBeUndefined();
    expect(sessionCookieValue('board_session; other=board_session')).toBeUndefined();
    expect(sessionCookieValue('xboard_session=1')).toBeUndefined();
  });
});

describe(readSessionCookie.name, () => {
  const signature = 'A'.repeat(43);

  it('reads back the text it was given', () => {
    expect(readSessionCookie(sessionCookieText(1_700_000_000_000, signature))).toEqual({
      expiryMs: 1_700_000_000_000,
      signature,
    });
  });

  it('reads nothing from malformed text', () => {
    expect(readSessionCookie('')).toBeUndefined();
    expect(readSessionCookie(`x.${signature}`)).toBeUndefined();
    expect(readSessionCookie(`1.${signature}A`)).toBeUndefined();
    expect(readSessionCookie(`1.${signature.slice(1)}=`)).toBeUndefined();
    expect(readSessionCookie(`-1.${signature}`)).toBeUndefined();
  });
});

describe(signedText.name, () => {
  it('names the cookie and its expiry', () => {
    expect(signedText(42)).toBe('board_session:42');
  });
});

describe('the session cookie', () => {
  it('is named board_session and lasts 30 days', () => {
    expect(SESSION_COOKIE).toBe('board_session');
    expect(SESSION_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });
});

describe(setCookieHeader.name, () => {
  it('sets the cookie for 30 days, over HTTPS only, hidden from scripts and other sites', () => {
    expect(setCookieHeader('v')).toBe('board_session=v; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000');
  });
});

describe('login waits', () => {
  const NOW = 1_000_000;
  const MINUTE = 60_000;

  function fail(times: number, from: LoginWaits = NO_FAILURES): LoginWaits {
    let waits = from;
    for (let i = 0; i < times; i++) waits = afterFailure(waits, NOW);
    return waits;
  }

  it('lets the first four wrong passwords through without waiting', () => {
    expect(fail(FREE_FAILURES - 1)).toEqual({ failures: 4, waitUntilMs: 0 });
    expect(loginWaitMs(fail(4), NOW)).toBe(0);
  });

  it('waits a minute after the fifth, doubling after each one more', () => {
    expect(loginWaitMs(fail(5), NOW)).toBe(MINUTE);
    expect(loginWaitMs(fail(6), NOW)).toBe(2 * MINUTE);
    expect(loginWaitMs(fail(7), NOW)).toBe(4 * MINUTE);
    expect(loginWaitMs(fail(5), NOW + 20_000)).toBe(40_000);
    expect(loginWaitMs(fail(5), NOW + MINUTE + 1)).toBe(0);
  });

  it('never waits more than an hour', () => {
    expect(loginWaitMs(fail(11), NOW)).toBe(60 * MINUTE);
    expect(loginWaitMs(fail(2000), NOW)).toBe(60 * MINUTE);
  });
});
