/** The host name, besides `localhost` and `127.0.0.1`, that the board is reached by from another device. */
export const REMOTE_HOST_VARIABLE = 'AGENT_BOARD_REMOTE_HOST';

/** The board's password, kept only as the hash `npm run board:password` prints. */
export const PASSWORD_HASH_VARIABLE = 'AGENT_BOARD_PASSWORD_HASH';

/** A password hash read from its text, `scrypt:<N>:<r>:<p>:<salt>:<key>`, the salt and key in base64url. */
export interface PasswordHash {
  readonly cost: number;
  readonly blockSize: number;
  readonly parallelization: number;
  readonly salt: string;
  readonly key: string;
}

/**
 * The salt must be at least 16 bytes and the key at least 32, so a hand-made hash with an empty key cannot match every
 * password. Colons, not `$`, separate the parts, so the hash can be pasted into a shell or an env file without quoting.
 */
const HASH_TEXT = /^scrypt:(?<n>\d{1,8}):(?<r>\d{1,3}):(?<p>\d{1,3}):(?<salt>[\w-]{22,}):(?<key>[\w-]{43,})$/;

/** The parts of a password hash, or undefined when the text is not one. */
export function readPasswordHash(text: string): PasswordHash | undefined {
  const groups = HASH_TEXT.exec(text)?.groups as Record<'n' | 'r' | 'p' | 'salt' | 'key', string> | undefined;
  if (groups === undefined) return undefined;
  return {
    cost: Number(groups.n),
    blockSize: Number(groups.r),
    parallelization: Number(groups.p),
    salt: groups.salt,
    key: groups.key,
  };
}

/** Whether other devices may reach the board, and the line the server logs at start to say so. */
export interface RemoteAccess {
  /** Set only when remote access is on, with {@link passwordHash}. */
  readonly host?: string;
  readonly passwordHash?: string;
  readonly note: string;
}

/**
 * Remote access is on only when both the remote host and a well-formed password hash are set, so the remote host is
 * never reachable without a login.
 */
export function remoteAccess(hostValue: string | undefined, hashValue: string | undefined): RemoteAccess {
  const host = hostValue?.trim() ?? '';
  const hash = hashValue?.trim() ?? '';
  const off = 'Remote access is off';
  if (host === '' && hash === '') return { note: `${off}: only this machine can use the board.` };
  if (hash === '') return { note: `${off}: ${REMOTE_HOST_VARIABLE} is set but ${PASSWORD_HASH_VARIABLE} is not.` };
  if (readPasswordHash(hash) === undefined)
    return { note: `${off}: ${PASSWORD_HASH_VARIABLE} is not a hash made by npm run board:password.` };
  if (host === '') return { note: `${off}: ${PASSWORD_HASH_VARIABLE} is set but ${REMOTE_HOST_VARIABLE} is not.` };
  return { host, passwordHash: hash, note: `Remote access is on for ${host}: requests for it need the password.` };
}

/**
 * The environment without the password hash, for every program the board starts for an agent or an install: with
 * the hash, an agent could sign its own login cookie. Applied to the environment after every file's own variables
 * are added, so no file can put it back.
 */
export function withoutPasswordHash<T extends Readonly<Record<string, string | undefined>>>(env: T): T {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name !== PASSWORD_HASH_VARIABLE)) as T;
}
