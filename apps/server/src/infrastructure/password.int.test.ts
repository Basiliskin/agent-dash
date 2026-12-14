import { describe, expect, it } from 'vitest';
import { readPasswordHash } from '../domain/remote-access.js';
import { hashPassword, passwordLogin, remoteLogin } from './password.js';

describe(hashPassword.name, () => {
  const hash = hashPassword('correct horse');

  it('makes a hash the domain can read, with a new salt each time', () => {
    expect(readPasswordHash(hash)).toMatchObject({ cost: 32768, blockSize: 8, parallelization: 1 });
    expect(hashPassword('correct horse')).not.toBe(hash);
  });

  it('checks the right password and refuses a wrong one', async () => {
    const keys = passwordLogin(hash);
    expect(await keys.checkPassword('correct horse')).toBe(true);
    expect(await keys.checkPassword('correct horsf')).toBe(false);
    expect(await keys.checkPassword('')).toBe(false);
  });

  it('refuses every password against a malformed hash, or one with settings scrypt refuses', async () => {
    expect(await passwordLogin('hunter2').checkPassword('correct horse')).toBe(false);
    const parts = hash.split(':');
    const huge = ['scrypt', '33554432', '8', '1', parts[4], parts[5]].join(':');
    expect(await passwordLogin(huge).checkPassword('correct horse')).toBe(false);
  });
});

describe(passwordLogin.name, () => {
  const keys = passwordLogin(hashPassword('pw'));
  const NOW = 1_700_000_000_000;

  it('accepts a cookie it signed until it expires', () => {
    const cookie = keys.sign(NOW + 1000);
    expect(keys.valid(cookie, NOW)).toBe(true);
    expect(keys.valid(cookie, NOW + 1000)).toBe(false);
  });

  it('refuses a cookie that was changed, is malformed, or was signed for another password', () => {
    const cookie = keys.sign(NOW + 1000);
    const [, signature] = cookie.split('.');
    expect(keys.valid(`${String(NOW + 999_999)}.${signature ?? ''}`, NOW)).toBe(false);
    expect(keys.valid(`${cookie.slice(0, -1)}${cookie.endsWith('A') ? 'B' : 'A'}`, NOW)).toBe(false);
    expect(keys.valid('nonsense', NOW)).toBe(false);
    expect(passwordLogin(hashPassword('pw')).valid(cookie, NOW)).toBe(false);
  });
});

describe(remoteLogin.name, () => {
  it('is there only when remote access is on', () => {
    const passwordHash = hashPassword('pw');
    expect(remoteLogin({ remoteHost: 'mac.tail.ts.net', passwordHash })).toMatchObject({
      remoteHost: 'mac.tail.ts.net',
    });
    expect(remoteLogin({ passwordHash })).toBeNull();
    expect(remoteLogin({ remoteHost: 'mac.tail.ts.net' })).toBeNull();
  });
});
