import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AGENT_NAME } from '../domain/new-agent.js';

/** A name an environment variable can have. */
export const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The names of a folder's `<name>.json` files whose name is a plain lowercase one, sorted; none if it is missing. */
export async function jsonFileNames(dir: string): Promise<string[]> {
  const entries = await readdir(dir).catch(() => []);
  return entries
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .filter((name) => AGENT_NAME.test(name))
    .sort();
}

/** Each `<name>.json` in the folder as `read` makes it from the file's fields, or the reason it cannot be used. */
export async function readJsonFiles<T extends object>(
  dir: string,
  read: (name: string, fields: Record<string, unknown>) => T,
): Promise<(({ name: string } & T) | { name: string; problem: string })[]> {
  const one = async (name: string) => {
    try {
      const json = JSON.parse(await readFile(join(dir, `${name}.json`), 'utf8')) as unknown;
      if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('it must be an object');
      return { name, ...read(name, json as Record<string, unknown>) };
    } catch (error) {
      const problem = error instanceof SyntaxError ? `it is not JSON: ${error.message}` : (error as Error).message;
      return { name, problem };
    }
  };
  return Promise.all((await jsonFileNames(dir)).map(one));
}

/** The file's `description`, when it has one. */
export function descriptionOf({ description }: Record<string, unknown>): { description?: string } {
  if (description === undefined) return {};
  if (typeof description !== 'string') throw new Error('"description" must be text');
  return { description };
}

export function asFields(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`"${field}" must be an object`);
  return value as Record<string, unknown>;
}

/** The file's `env`: each variable's name and its text. */
export function envTexts(value: unknown): [string, string][] {
  const entries = Object.entries(asFields(value, 'env'));
  if (entries.some(([key, v]) => !VARIABLE.test(key) || typeof v !== 'string')) {
    throw new Error('"env" must map each variable name to its text');
  }
  return entries as [string, string][];
}

export function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}
