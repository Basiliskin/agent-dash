import { readFileSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseEnv } from 'node:util';
import { EnvFileStore } from '../application/backup-ports.js';

/** Where the board's env file is when `AGENT_BOARD_ENV_FILE` names none: outside every repo, so no task copies it. */
export function defaultEnvFile(home: string): string {
  return join(home, '.config', 'agent-board', 'env');
}

/**
 * The settings the board reads: its env file's `NAME=value` lines, under the variables set when it started, which win.
 * The file is read for the board alone and never added to the environment its sessions get, so a secret kept there,
 * such as `JIRA_API_TOKEN`, reaches no agent. The default file may be missing; a file named by `AGENT_BOARD_ENV_FILE`
 * must be there.
 */
export function boardEnv(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): Record<string, string | undefined> {
  const named = env['AGENT_BOARD_ENV_FILE'];
  const path = envFilePath(env, home);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (named === undefined && (error as NodeJS.ErrnoException).code === 'ENOENT') return { ...env };
    throw new Error(`Cannot read the env file ${path}: ${(error as Error).message}`, { cause: error });
  }
  return { ...parseEnv(text), ...env };
}

/** The env file the board reads: the one `AGENT_BOARD_ENV_FILE` names, else the default. */
export function envFilePath(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return env['AGENT_BOARD_ENV_FILE'] ?? defaultEnvFile(home);
}

/**
 * The env file as a restore reads and writes it. Writing sets each variable given on the line that had it, or on a
 * new line at the end, and keeps every other line and comment. The file is readable by its owner alone.
 */
export class FileEnvStore extends EnvFileStore {
  constructor(private readonly path: string) {
    super();
  }

  async read(): Promise<Record<string, string>> {
    return parseEnv(await this.text()) as Record<string, string>;
  }

  async write(values: Readonly<Record<string, string>>): Promise<void> {
    const lines = (await this.text()).split('\n');
    if (lines.at(-1) === '') lines.pop();
    for (const [name, value] of Object.entries(values)) {
      const line = `${name}=${quoted(value)}`;
      const at = lines.findIndex((l) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(l));
      if (at === -1) lines.push(line);
      else lines.splice(at, valueLines(lines, at), line);
    }
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    await writeFile(this.path, `${lines.join('\n')}\n`, { mode: 0o600 });
    await chmod(this.path, 0o600);
  }

  private async text(): Promise<string> {
    try {
      return await readFile(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw error;
    }
  }
}

/**
 * How many lines the variable on line `at` takes: one, or, for a quoted value that goes on past its line, up to the
 * line that closes its quote (the rest of the file when none does, as the env file's reader takes it).
 */
function valueLines(lines: readonly string[], at: number): number {
  const value = (lines[at] ?? '').replace(/^[^=]*=\s*/, '');
  const quote = value.charAt(0);
  if (!["'", '"', '`'].includes(quote) || value.includes(quote, 1)) return 1;
  const close = lines.findIndex((l, i) => i > at && l.includes(quote));
  return (close === -1 ? lines.length : close + 1) - at;
}

/**
 * The value in quotes the env file's reader gives back as it is: single quotes or backticks, which it reads literally,
 * else double quotes, where it would turn `\n` into a line break, so only for a value without backslashes or breaks.
 */
function quoted(value: string): string {
  const literal = ["'", '`'].find((q) => !value.includes(q));
  if (literal !== undefined) return `${literal}${value}${literal}`;
  if (!/["\\\n]/.test(value)) return `"${value}"`;
  throw new Error('This value has quotes of every kind and cannot be written to the env file');
}
