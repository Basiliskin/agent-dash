import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CardWork, TriggerFields } from '@agent-board/events';
import type { CardSpec } from '../application/ports.js';

const CARD_FILE = /^([a-z][a-z0-9-]*)\.json$/;

/** The fields of one JSON file, read with the checks every card file shares. */
export interface Fields {
  /** A required line of text. */
  text(key: string): string;
  /** A line of text the file may leave out. */
  optional(key: string): string | undefined;
  /** What a new card takes: `title`, `goal`, optional `template` or `agent`, `work` ("repo" or "general") and `project`. */
  card(): CardSpec;
}

/**
 * Reads every `<name>.json` in a folder the user keeps (lowercase letters, digits and dashes), in name order. A
 * file that cannot be read is listed with the reason instead, as `<label>/<name>.json: <reason>`.
 */
export async function readCardFiles<T>(
  dir: string,
  label: string,
  repoPath: string,
  read: (name: string, fields: Fields) => T,
): Promise<({ name: string; item: T } | { name: string; problem: string })[]> {
  const files = await readdir(dir).catch(() => []);
  const names = files.flatMap((file) => CARD_FILE.exec(file)?.slice(1, 2) ?? []).sort();
  return Promise.all(
    names.map(async (name) => {
      try {
        const json = JSON.parse(await readFile(join(dir, `${name}.json`), 'utf8')) as unknown;
        return { name, item: read(name, fields(json, repoPath)) };
      } catch (error) {
        return { name, problem: `${label}/${name}.json: ${(error as Error).message}` };
      }
    }),
  );
}

/**
 * Writes `<name>.json` as a person would, after checking it as the reader does, so a file the reader would reject is
 * never written.
 */
export async function writeCardFile(
  dir: string,
  name: string,
  json: Record<string, string>,
  check: (fields: Fields) => unknown,
): Promise<void> {
  check(fields(json, ''));
  await mkdir(dir, { recursive: true });
  await writeFile(cardFilePath(dir, name), `${JSON.stringify(json, null, 2)}\n`);
}

/** Deletes `<name>.json`; rejects when there is none. */
export async function removeCardFile(dir: string, name: string): Promise<void> {
  await rm(cardFilePath(dir, name));
}

/** A card's fields as its file holds them: repo work, the default, is left out. */
export function cardJson(card: TriggerFields): Record<string, string> {
  const { work, ...rest } = card;
  return work === 'general' ? { ...rest, work } : rest;
}

function cardFilePath(dir: string, name: string): string {
  if (!CARD_FILE.test(`${name}.json`)) throw new Error(`${name} cannot be a file name`);
  return join(dir, `${name}.json`);
}

function fields(json: unknown, repoPath: string): Fields {
  const values = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
  const text = (key: string): string => {
    const value = values[key];
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`needs "${key}": a line of text`);
    return value;
  };
  const optional = (key: string) => (values[key] === undefined ? undefined : text(key));
  const pick = (key: 'template' | 'agent' | 'project') => (values[key] === undefined ? {} : { [key]: text(key) });
  return {
    text,
    optional,
    card: () => ({
      title: text('title'),
      goal: text('goal'),
      work: work(values['work'], repoPath),
      ...pick('template'),
      ...pick('agent'),
      ...pick('project'),
    }),
  };
}

function work(value: unknown, repoPath: string): CardWork {
  if (value === undefined || value === 'repo') return { kind: 'repo', repoPath };
  if (value === 'general') return { kind: 'general' };
  throw new Error('has "work" other than "repo" or "general"');
}
