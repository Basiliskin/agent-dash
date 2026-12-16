import { createCipheriv, createDecipheriv, randomBytes, scrypt, type ScryptOptions } from 'node:crypto';
import type { SealedSecrets } from '@agent-board/events';
import { SecretBox } from '../application/backup-ports.js';

/** scrypt's cost for new files: 128 MB and about half a second, so guessing passphrases is slow. */
const COST = { n: 2 ** 17, r: 8, p: 1 };
/**
 * The most a file may ask for: what the board writes itself, so a file someone else made cannot make the board use
 * more than about 128 MB, nor more work, each time its passphrase is tried.
 */
const MOST = COST;
const CIPHER = 'aes-256-gcm';

/**
 * Locks a backup's secrets with a key scrypt makes from the passphrase and a random salt, then AES-256-GCM, whose tag
 * proves on opening that the passphrase was right and nothing was changed.
 */
export class ScryptSecretBox extends SecretBox {
  constructor(private readonly cost: { n: number; r: number; p: number } = COST) {
    super();
  }

  async seal(plain: string, passphrase: string): Promise<SealedSecrets> {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(passphrase, salt, this.cost);
    const cipher = createCipheriv(CIPHER, key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const b64 = (bytes: Buffer) => bytes.toString('base64');
    return {
      kdf: 'scrypt',
      ...this.cost,
      salt: b64(salt),
      iv: b64(iv),
      tag: b64(cipher.getAuthTag()),
      data: b64(data),
    };
  }

  async open(sealed: SealedSecrets, passphrase: string): Promise<string | undefined> {
    const { n, r, p } = sealed;
    if (n > MOST.n || r > MOST.r || p > MOST.p) return undefined;
    const bytes = (text: string) => Buffer.from(text, 'base64');
    try {
      // A cost scrypt cannot take, from a file made elsewhere, opens nothing rather than failing the request.
      const key = await deriveKey(passphrase, bytes(sealed.salt), { n, r, p });
      const decipher = createDecipheriv(CIPHER, key, bytes(sealed.iv));
      decipher.setAuthTag(bytes(sealed.tag));
      return Buffer.concat([decipher.update(bytes(sealed.data)), decipher.final()]).toString('utf8');
    } catch {
      return undefined;
    }
  }
}

function deriveKey(passphrase: string, salt: Buffer, cost: { n: number; r: number; p: number }): Promise<Buffer> {
  const options: ScryptOptions = { N: cost.n, r: cost.r, p: cost.p, maxmem: 256 * cost.n * cost.r * cost.p };
  return new Promise((resolve, reject) => {
    scrypt(passphrase.normalize('NFC'), salt, 32, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
