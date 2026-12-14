// Ports a backup needs from the outside world: a lock for its secrets, and the board's env file.
import type { SealedSecrets } from '@agent-board/events';

/** Locks text with a passphrase, and opens it again. */
export abstract class SecretBox {
  abstract seal(plain: string, passphrase: string): Promise<SealedSecrets>;
  /** The text, or `undefined` when the passphrase does not open it. */
  abstract open(sealed: SealedSecrets, passphrase: string): Promise<string | undefined>;
}

/** The board's env file (`~/.config/agent-board/env`), which the board reads only when it starts. */
export abstract class EnvFileStore {
  /** Its `NAME=value` lines; none when there is no file. */
  abstract read(): Promise<Record<string, string>>;
  /** Sets each variable given, in place of its old line, keeping every other line. */
  abstract write(values: Readonly<Record<string, string>>): Promise<void>;
}
