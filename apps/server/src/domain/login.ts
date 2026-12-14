import { hostname } from './request-host.js';

/** The headers that say where a request came from and what it was sent to. */
export interface RequestOrigin {
  /** Set only when remote access is on. */
  readonly remoteHost: string | undefined;
  readonly host: string | undefined;
  /** Every `X-Forwarded-Host` entry, joined with commas. */
  readonly forwardedHost: string | undefined;
  readonly forwardedFor: string | undefined;
}

/**
 * A request needs a login when remote access is on and it was sent to the remote host, in `Host` or any
 * `X-Forwarded-Host` entry, or it came through a proxy that names the client in `X-Forwarded-For`. The second rule
 * matters: `tailscale serve` picks the site by its TLS name and passes `Host` on as the client sent it, so another
 * device can send `Host: localhost`; it always sets `X-Forwarded-For`, which the board's own forwarding never sends.
 */
export function needsLogin(origin: RequestOrigin): boolean {
  if (origin.remoteHost === undefined) return false;
  if (origin.forwardedFor !== undefined) return true;
  const remote = origin.remoteHost.toLowerCase();
  const hosts = [origin.host ?? '', ...(origin.forwardedHost ?? '').split(',')];
  return hosts.some((header) => hostname(header) === remote);
}

/** Checks the board's password and signs and checks login cookies, with a key derived from the password's hash. */
export interface LoginKeys {
  checkPassword(password: string): Promise<boolean>;
  /** A cookie value that lasts until `expiryMs`. */
  sign(expiryMs: number): string;
  /** Whether the cookie value was signed with this key and has not expired. */
  valid(cookie: string, nowMs: number): boolean;
}

/** Remote access when it is on: the host other devices reach the board by, and the login's keys. */
export interface RemoteLogin {
  readonly remoteHost: string;
  readonly keys: LoginKeys;
}

/** The cookie that holds a login. */
export const SESSION_COOKIE = 'board_session';

/** A login lasts this long after the last request that used it. */
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

/** The value of the session cookie in a `Cookie` header, the first if there are several. */
export function sessionCookieValue(header: string | undefined): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/** A session cookie's value read from its text, `<expiry ms>.<HMAC-SHA256 in base64url>`. */
export interface SessionCookie {
  readonly expiryMs: number;
  readonly signature: string;
}

const SESSION_TEXT = /^(?<expiry>\d{1,15})\.(?<signature>[\w-]{43})$/;

/** The session cookie's parts, or undefined when its text is not one. */
export function readSessionCookie(text: string): SessionCookie | undefined {
  const groups = SESSION_TEXT.exec(text)?.groups as Record<'expiry' | 'signature', string> | undefined;
  return groups === undefined ? undefined : { expiryMs: Number(groups.expiry), signature: groups.signature };
}

/** The cookie's text, from its expiry and the signature of {@link signedText}. */
export function sessionCookieText(expiryMs: number, signature: string): string {
  return `${String(expiryMs)}.${signature}`;
}

/** What a session cookie's signature covers. */
export function signedText(expiryMs: number): string {
  return `${SESSION_COOKIE}:${String(expiryMs)}`;
}

/** The `Set-Cookie` header for a login: sent only over HTTPS, never to scripts, and not with other sites' requests. */
export function setCookieHeader(value: string): string {
  const maxAge = String(SESSION_MS / 1000);
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

/** Wrong passwords in a row, and until when logins wait. Kept in memory only. */
export interface LoginWaits {
  readonly failures: number;
  readonly waitUntilMs: number;
}

export const NO_FAILURES: LoginWaits = { failures: 0, waitUntilMs: 0 };

/** Wrong passwords allowed in a row before logins wait. */
export const FREE_FAILURES = 5;

const MINUTE_MS = 60_000;
const LONGEST_WAIT_MINUTES = 60;

/** How long logins still wait, 0 when they do not. */
export function loginWaitMs(waits: LoginWaits, nowMs: number): number {
  return Math.max(0, waits.waitUntilMs - nowMs);
}

/** After a wrong password: from the fifth in a row, logins wait 1 minute, then 2, 4 and so on, up to an hour. */
export function afterFailure(waits: LoginWaits, nowMs: number): LoginWaits {
  const failures = waits.failures + 1;
  if (failures < FREE_FAILURES) return { failures, waitUntilMs: 0 };
  const minutes = Math.min(LONGEST_WAIT_MINUTES, 2 ** (failures - FREE_FAILURES));
  return { failures, waitUntilMs: nowMs + minutes * MINUTE_MS };
}
