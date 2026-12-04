import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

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
  const path = named ?? defaultEnvFile(home);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (named === undefined && (error as NodeJS.ErrnoException).code === 'ENOENT') return { ...env };
    throw new Error(`Cannot read the env file ${path}: ${(error as Error).message}`, { cause: error });
  }
  return { ...parseEnv(text), ...env };
}
