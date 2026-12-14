import type { IncomingMessage, ServerResponse } from 'node:http';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  afterFailure,
  loginWaitMs,
  needsLogin,
  NO_FAILURES,
  SESSION_MS,
  sessionCookieValue,
  setCookieHeader,
  type LoginKeys,
  type LoginWaits,
  type RemoteLogin,
} from '../../domain/login.js';

/** Where the board sends the password; the board itself calls it at `/api/login`. */
export const LOGIN_PATH = '/login';

/** What a request for the remote host without a valid login is told. */
export const LOGIN_NEEDED_MESSAGE = 'Log in to use the board from here.';

export const WRONG_PASSWORD_MESSAGE = 'Wrong password.';

type Request = IncomingMessage & { readonly body?: unknown };

/**
 * When remote access is on, a request for the remote host needs a valid session cookie, which each such request
 * renews for another 30 days; without one it gets 401. `POST /login` checks the password and sets the cookie. After
 * five wrong passwords in a row, logins wait (429), counted in memory. Logins and failures go to the server's log
 * only: the password is machine config, not board state, so no event is written. Registered after the host check
 * and the JSON body parser.
 */
export function requireLogin(
  app: NestExpressApplication,
  remote: RemoteLogin | null,
  now: () => number = Date.now,
): void {
  if (remote === null) return;
  const gate = new LoginGate(remote.remoteHost, remote.keys, now);
  // One login is checked at a time, so a burst of guesses cannot all start before the first failure is counted.
  let checking = Promise.resolve();
  app.use((request: Request, response: ServerResponse, next: () => void) => {
    if (request.method === 'POST' && pathOf(request) === LOGIN_PATH) {
      checking = checking.then(() => gate.logIn(request, response)).catch(() => undefined);
      return;
    }
    gate.check(request, response, next);
  });
}

class LoginGate {
  private readonly logger = new Logger('Login');
  private waits: LoginWaits = NO_FAILURES;

  constructor(
    private readonly remoteHost: string,
    private readonly keys: LoginKeys,
    private readonly now: () => number,
  ) {}

  async logIn(request: Request, response: ServerResponse): Promise<void> {
    const from = request.headersDistinct['x-forwarded-for']?.join(', ') ?? 'this machine';
    const password = passwordIn(request.body);
    if (password === undefined) {
      answer(response, 400, 'Send the password as {"password": "…"}.');
      return;
    }
    const waitSeconds = Math.ceil(loginWaitMs(this.waits, this.now()) / 1000);
    if (waitSeconds > 0) {
      this.logger.warn(`Login from ${from} refused: logins wait ${waitText(waitSeconds)} after wrong passwords.`);
      const retry = { 'retry-after': String(waitSeconds) };
      answer(response, 429, `Too many wrong passwords: try again in ${waitText(waitSeconds)}.`, retry);
      return;
    }
    if (!(await this.keys.checkPassword(password))) {
      this.waits = afterFailure(this.waits, this.now());
      const waiting = Math.ceil(loginWaitMs(this.waits, this.now()) / 1000);
      const then = waiting > 0 ? `; logins wait ${waitText(waiting)}` : '';
      this.logger.warn(`Wrong password from ${from} (${String(this.waits.failures)} in a row)${then}.`);
      answer(response, 401, WRONG_PASSWORD_MESSAGE);
      return;
    }
    this.waits = NO_FAILURES;
    this.logger.log(`Logged in from ${from}.`);
    response.writeHead(204, { 'set-cookie': this.renewedCookie() });
    response.end();
  }

  /** Lets a request through when it needs no login or has a valid one, renewing that one's cookie. */
  check(request: IncomingMessage, response: ServerResponse, next: () => void): void {
    const origin = {
      remoteHost: this.remoteHost,
      host: request.headers.host,
      forwardedHost: request.headersDistinct['x-forwarded-host']?.join(','),
      forwardedFor: request.headersDistinct['x-forwarded-for']?.join(','),
    };
    if (!needsLogin(origin)) {
      next();
      return;
    }
    const cookie = sessionCookieValue(request.headers.cookie);
    if (cookie === undefined || !this.keys.valid(cookie, this.now())) {
      answer(response, 401, LOGIN_NEEDED_MESSAGE);
      return;
    }
    response.setHeader('set-cookie', this.renewedCookie());
    next();
  }

  private renewedCookie(): string {
    return setCookieHeader(this.keys.sign(this.now() + SESSION_MS));
  }
}

function pathOf(request: IncomingMessage): string {
  const url = request.url ?? '/';
  const query = url.indexOf('?');
  return query === -1 ? url : url.slice(0, query);
}

function passwordIn(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const password = (body as { password?: unknown }).password;
  return typeof password === 'string' && password !== '' ? password : undefined;
}

function waitText(seconds: number): string {
  if (seconds < 60) return `${String(seconds)} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${String(minutes)} minutes`;
}

function answer(response: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify({ statusCode: status, message }));
}
