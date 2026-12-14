import { describe, expect, it } from 'vitest';
import { InMemoryEnvFile, PlainBox } from './backup-fakes.test.js';
import { EnvFileStore, SecretBox } from './backup-ports.js';

describe('SecretBox', () => {
  it('is the port that locks text with a passphrase, and opens it only with the same one', async () => {
    const box: SecretBox = new PlainBox();
    const sealed = await box.seal('{"env":{}}', 'a long passphrase');
    expect(await box.open(sealed, 'a long passphrase')).toBe('{"env":{}}');
    expect(await box.open(sealed, 'another one')).toBeUndefined();
  });
});

describe('EnvFileStore', () => {
  it('is the port that reads the board’s env file and sets variables in it', async () => {
    const file: EnvFileStore = new InMemoryEnvFile();
    await file.write({ TOKEN: 't' });
    await file.write({ HOST: 'h' });
    expect(await file.read()).toEqual({ TOKEN: 't', HOST: 'h' });
  });
});
