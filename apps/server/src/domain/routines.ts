import type { RoutineSettings } from '@agent-board/events';
import { parseCron } from './cron.js';
import { DomainError } from './domain-error.js';
import { triggerName } from './triggers.js';

/** A routine: when it fires, what its agent is told, and what a briefing may cost. */
export interface Routine {
  readonly name: string;
  readonly title: string;
  /** Five-field cron time, in the server's time zone. */
  readonly cron: string;
  /** What to watch, in the user's own words. */
  readonly instructions: string;
  readonly model: string;
  readonly costLimitUsd: number;
}

export const DEFAULT_ROUTINE_MODEL = 'sonnet';
export const DEFAULT_ROUTINE_COST_USD = 1;

const FIELDS = ['cron', 'title', 'instructions', 'model', 'costLimitUsd'];
/** A model's name or alias, such as "sonnet"; never something `claude` could read as a flag. */
const MODEL = /^[a-z0-9][\w.[\]-]*$/i;

/** The longest name whose `<name>.json` a file system takes: 255 bytes, less the ending. */
const MAX_NAME_LENGTH = 250;

/**
 * A routine from its file's fields; throws with the reason it cannot be used. A field it does not know is refused, so
 * a misspelled cost limit is not ignored, and nobody thinks a routine can be given tools.
 */
export function readRoutine(name: string, fields: Readonly<Record<string, unknown>>): Routine {
  const unknown = Object.keys(fields).find((key) => !FIELDS.includes(key));
  if (unknown !== undefined) throw new Error(`"${unknown}" is not a routine's field; it takes ${FIELDS.join(', ')}`);
  const cron = line(fields, 'cron');
  parseCron(cron);
  const { model = DEFAULT_ROUTINE_MODEL, costLimitUsd = DEFAULT_ROUTINE_COST_USD } = fields;
  if (typeof model !== 'string' || !MODEL.test(model)) {
    throw new Error('"model" must be a Claude model, such as "sonnet"');
  }
  if (typeof costLimitUsd !== 'number' || !Number.isFinite(costLimitUsd) || costLimitUsd <= 0) {
    throw new Error('"costLimitUsd" must be a number of US dollars above 0');
  }
  return { name, title: line(fields, 'title'), cron, instructions: line(fields, 'instructions'), model, costLimitUsd };
}

/** A routine the user drafted, checked as its file will be when it is read. */
export function checkRoutine(name: string, fields: Readonly<Record<string, unknown>>): Routine {
  if (name.length > MAX_NAME_LENGTH) {
    throw new DomainError(`A name can have at most ${String(MAX_NAME_LENGTH)} characters`);
  }
  try {
    return readRoutine(triggerName(name), fields);
  } catch (error) {
    throw new DomainError((error as Error).message);
  }
}

/** What the routine's file sets: all of it but its name. */
export function routineSettings({ title, cron, instructions, model, costLimitUsd }: Routine): RoutineSettings {
  return { title, cron, instructions, model, costLimitUsd };
}

function line(fields: Readonly<Record<string, unknown>>, key: string): string {
  const value = fields[key];
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`it needs "${key}": text`);
  return value.trim();
}
