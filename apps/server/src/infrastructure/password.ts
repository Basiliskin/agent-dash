import { createHmac, randomBytes, scrypt, scryptSync, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { readSessionCookie, sessionCookieText, signedText, type LoginKeys, type RemoteLogin } from '../domain/login.js';
import { readPasswordHash } from '../domain/remote-access.js';
import type { ServerConfig } from './config.js';

/** scrypt's cost settings for a new hash: about 70 ms and 32 MB per check. */
const COST = 2 ** 15;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
/** Node's default limit is 32 MB, just under what the cost above needs. */
const MAX_MEMORY = 64 * 1024 * 1024;

/** The hash `npm run board:password` prints, `scrypt:<N>:<r>:<p>:<salt>:<key>`, with a new random salt. */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const options = { N: COST, r: BLOCK_SIZE, p: PARALLELIZATION, maxmem: MAX_MEMORY };
  const key = scryptSync(password, salt, KEY_BYTES, options);
  const parts = [COST, BLOCK_SIZE, PARALLELIZATION].map(String);
  return ['scrypt', ...parts, salt.toString('base64url'), key.toString('base64url')].join(':');
}

/** Whether the password matches the hash; false for a hash that is malformed or whose settings scrypt refuses. */
async function checkPassword(password: string, hash: string): Promise<boolean> {
  const parts = readPasswordHash(hash);
  if (parts === undefined) return false;
  const expected = Buffer.from(parts.key, 'base64url');
  const options = { N: parts.cost, r: parts.blockSize, p: parts.parallelization, maxmem: MAX_MEMORY };
  try {
    const actual = await derive(password, Buffer.from(parts.salt, 'base64url'), expected.length, options);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function derive(password: string, salt: Buffer, length: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, length, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** The key session cookies are signed with, derived from the hash: a new password logs every device out. */
function sessionKey(hash: string): Buffer {
  return createHmac('sha256', hash).update('agent-board session key').digest();
}

function signature(expiryMs: number, key: Buffer): string {
  return createHmac('sha256', key).update(signedText(expiryMs)).digest('base64url');
}

/** A session cookie's value that lasts until `expiryMs`. */
function signSession(expiryMs: number, key: Buffer): string {
  return sessionCookieText(expiryMs, signature(expiryMs, key));
}

/** Whether the cookie was signed with this key and has not expired. */
function validSession(text: string, key: Buffer, nowMs: number): boolean {
  const cookie = readSessionCookie(text);
  if (cookie === undefined) return false;
  const expected = Buffer.from(signature(cookie.expiryMs, key));
  const actual = Buffer.from(cookie.signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected) && cookie.expiryMs > nowMs;
}

/** The login's keys for this hash: the password is checked against it, and cookies are signed with a key from it. */
export function passwordLogin(hash: string): LoginKeys {
  const key = sessionKey(hash);
  return {
    checkPassword: (password) => checkPassword(password, hash),
    sign: (expiryMs) => signSession(expiryMs, key),
    valid: (cookie, nowMs) => validSession(cookie, key, nowMs),
  };
}

/** Remote access's host and login keys, or null when it is off. */
export function remoteLogin({
  remoteHost,
  passwordHash,
}: Pick<ServerConfig, 'remoteHost' | 'passwordHash'>): RemoteLogin | null {
  return remoteHost === undefined || passwordHash === undefined
    ? null
    : { remoteHost, keys: passwordLogin(passwordHash) };
}
