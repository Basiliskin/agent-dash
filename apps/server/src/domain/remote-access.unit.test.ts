import { describe, expect, it } from 'vitest';
import {
  PASSWORD_HASH_VARIABLE,
  readPasswordHash,
  remoteAccess,
  REMOTE_HOST_VARIABLE,
  withoutPasswordHash,
} from './remote-access.js';

describe('the variables', () => {
  it('are the ones the user sets', () => {
    expect(REMOTE_HOST_VARIABLE).toBe('AGENT_BOARD_REMOTE_HOST');
    expect(PASSWORD_HASH_VARIABLE).toBe('AGENT_BOARD_PASSWORD_HASH');
  });
});

const SALT = 'c2FsdHNhbHRzYWx0c2FsdA';
const KEY = 'a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2U';
const HASH = `scrypt:32768:8:1:${SALT}:${KEY}`;

describe(readPasswordHash.name, () => {
  it('reads the parts of a hash', () => {
    expect(readPasswordHash(HASH)).toEqual({ cost: 32768, blockSize: 8, parallelization: 1, salt: SALT, key: KEY });
  });

  it('reads nothing from text that is not a hash, or whose salt or key is too short to be safe', () => {
    expect(readPasswordHash('')).toBeUndefined();
    expect(readPasswordHash('hunter2')).toBeUndefined();
    expect(readPasswordHash(`scrypt$32768$8$1$${SALT}$${KEY}`)).toBeUndefined();
    expect(readPasswordHash(`scrypt:32768:8:1:${SALT}:a`)).toBeUndefined();
    expect(readPasswordHash(`scrypt:32768:8:1:abc:${KEY}`)).toBeUndefined();
    expect(readPasswordHash(`bcrypt:32768:8:1:${SALT}:${KEY}`)).toBeUndefined();
  });
});

describe(remoteAccess.name, () => {
  it('is on only when both the remote host and a hash are set', () => {
    expect(remoteAccess(' mac.tail.ts.net ', ` ${HASH} `)).toEqual({
      host: 'mac.tail.ts.net',
      passwordHash: HASH,
      note: 'Remote access is on for mac.tail.ts.net: requests for it need the password.',
    });
  });

  it('is off when neither is set, saying only this machine can use the board', () => {
    expect(remoteAccess(undefined, undefined)).toEqual({
      note: 'Remote access is off: only this machine can use the board.',
    });
    expect(remoteAccess('  ', '')).toEqual({ note: 'Remote access is off: only this machine can use the board.' });
  });

  it('is off when only one is set, naming the one that is missing', () => {
    expect(remoteAccess('mac.tail.ts.net', undefined)).toEqual({
      note: 'Remote access is off: AGENT_BOARD_REMOTE_HOST is set but AGENT_BOARD_PASSWORD_HASH is not.',
    });
    expect(remoteAccess(undefined, HASH)).toEqual({
      note: 'Remote access is off: AGENT_BOARD_PASSWORD_HASH is set but AGENT_BOARD_REMOTE_HOST is not.',
    });
  });

  it('is off when the hash is not one npm run board:password made', () => {
    expect(remoteAccess('mac.tail.ts.net', 'hunter2')).toEqual({
      note: 'Remote access is off: AGENT_BOARD_PASSWORD_HASH is not a hash made by npm run board:password.',
    });
  });
});

describe(withoutPasswordHash.name, () => {
  it('removes the hash and keeps every other variable', () => {
    const env = { [PASSWORD_HASH_VARIABLE]: HASH, PATH: '/bin', AGENT_BOARD_REMOTE_HOST: 'mac', EMPTY: undefined };
    expect(withoutPasswordHash(env)).toEqual({ PATH: '/bin', AGENT_BOARD_REMOTE_HOST: 'mac', EMPTY: undefined });
    expect(env).toHaveProperty(PASSWORD_HASH_VARIABLE);
  });

  it('leaves an environment without the hash as it was', () => {
    expect(withoutPasswordHash({ PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });
});
