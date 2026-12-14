import { readdir } from 'node:fs/promises';
import { AGENT_NAME } from '../domain/new-agent.js';

/** The names of a folder's `<name>.json` files whose name is a plain lowercase one, sorted; none if it is missing. */
export async function jsonFileNames(dir: string): Promise<string[]> {
  const entries = await readdir(dir).catch(() => []);
  return entries
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .filter((name) => AGENT_NAME.test(name))
    .sort();
}
