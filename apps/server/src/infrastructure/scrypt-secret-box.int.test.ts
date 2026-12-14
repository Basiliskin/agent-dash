import { describe, expect, it } from 'vitest';
import { ScryptSecretBox } from './scrypt-secret-box.js';

// A small cost, so the tests run fast; the board uses scrypt's own default of 2^17.
const box = new ScryptSecretBox({ n: 2 ** 10, r: 8, p: 1 });

describe(ScryptSecretBox.name, () => {
  it('locks text so only the same passphrase opens it', async () => {
    const sealed = await box.seal('{"env":{"TOKEN":"t0k"}}', 'correct horse battery');
    expect(sealed).toMatchObject({ kdf: 'scrypt', n: 1024, r: 8, p: 1 });
    expect(JSON.stringify(sealed)).not.toContain('t0k');
    expect(await box.open(sealed, 'correct horse battery')).toBe('{"env":{"TOKEN":"t0k"}}');
    expect(await box.open(sealed, 'wrong horse battery')).toBeUndefined();
  });

  it('refuses text changed after it was locked, and a cost too high to try', async () => {
    const sealed = await box.seal('secret', 'correct horse battery');
    const changed = { ...sealed, data: Buffer.from('other!').toString('base64') };
    expect(await box.open(changed, 'correct horse battery')).toBeUndefined();
    expect(await box.open({ ...sealed, n: 2 ** 18 }, 'correct horse battery')).toBeUndefined();
    expect(await box.open({ ...sealed, r: 9 }, 'correct horse battery')).toBeUndefined();
    expect(await box.open({ ...sealed, p: 2 }, 'correct horse battery')).toBeUndefined();
    expect(await box.open({ ...sealed, n: 3 }, 'correct horse battery')).toBeUndefined();
  });

  it('uses a slow cost unless told otherwise, and says when scrypt itself fails', async () => {
    const sealed = await new ScryptSecretBox().seal('x', 'correct horse battery');
    expect(sealed).toMatchObject({ n: 2 ** 17, r: 8, p: 1 });
    await expect(new ScryptSecretBox({ n: 3, r: 1, p: 1 }).seal('x', 'p')).rejects.toThrow();
  });
});
