import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The server variables that hold secrets, which the programs the board starts for agents must not get. */
export type SecretVariables = () => Promise<ReadonlySet<string>>;

/**
 * The variables the board's files name as holding secrets: a tool server's `env`, `headers` and `basicAuth`, and a
 * webhook's `secretEnv`. Read afresh each time, as the files change while the board runs; a file that cannot be read
 * names none. A tool server's values still reach an agent that is given that server, through its MCP config.
 */
export function secretVariables(toolsDir: string, webhooksDir: string): SecretVariables {
  return async () => {
    const tools = await jsonFiles(toolsDir);
    const hooks = await jsonFiles(webhooksDir);
    return new Set([
      ...tools.flatMap((file) => ['env', 'headers', 'basicAuth'].flatMap((field) => texts(file[field]))),
      ...hooks.flatMap((file) => texts({ secretEnv: file['secretEnv'] })),
    ]);
  };
}

/** The environment without the named variables. */
export function withoutSecrets(env: NodeJS.ProcessEnv, secrets: ReadonlySet<string>): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !secrets.has(key)));
}

async function jsonFiles(dir: string): Promise<Record<string, unknown>[]> {
  const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith('.json'));
  const files = await Promise.all(names.map((name) => readFile(join(dir, name), 'utf8').catch(() => '')));
  return files.flatMap((text): Record<string, unknown>[] => {
    try {
      const json = JSON.parse(text) as Record<string, unknown> | null;
      return typeof json === 'object' && json !== null && !Array.isArray(json) ? [json] : [];
    } catch {
      return [];
    }
  });
}

/** The text values of an object, such as the variable names under a tool server's `env`. */
function texts(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).filter((v): v is string => typeof v === 'string');
}
