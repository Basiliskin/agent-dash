import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CardWork } from '@agent-board/events';
import { ScheduleCatalog, type Schedule, type ScheduleFile } from '../application/ports.js';

const SCHEDULE_FILE = /^([a-z][a-z0-9-]*)\.json$/;

/**
 * Reads schedules from `schedules/<name>.json`. Never writes them. Each file holds a five-field `cron` time and the
 * card each run makes: `title`, `goal`, then optional `template` or `agent`, and `work`: `"repo"` (the default, on
 * the board's repo) or `"general"`. A file that cannot be read is listed with the reason, and never runs.
 */
export class FileScheduleCatalog extends ScheduleCatalog {
  constructor(
    private readonly schedulesDir: string,
    private readonly repoPath: string,
  ) {
    super();
  }

  async list(): Promise<ScheduleFile[]> {
    const files = await readdir(this.schedulesDir).catch(() => []);
    const names = files.flatMap((file) => SCHEDULE_FILE.exec(file)?.slice(1, 2) ?? []);
    return Promise.all(names.sort().map((name) => this.read(name)));
  }

  private async read(name: string): Promise<ScheduleFile> {
    try {
      const json = await readFile(join(this.schedulesDir, `${name}.json`), 'utf8');
      return { name, schedule: readSchedule(name, JSON.parse(json) as unknown, this.repoPath) };
    } catch (error) {
      return { name, problem: `schedules/${name}.json: ${(error as Error).message}` };
    }
  }
}

function readSchedule(name: string, config: unknown, repoPath: string): Schedule {
  const fields = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const text = (key: string): string => {
    const value = fields[key];
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`needs "${key}": a line of text`);
    return value;
  };
  const optional = (key: 'template' | 'agent') => (fields[key] === undefined ? {} : { [key]: text(key) });
  return {
    name,
    cron: text('cron'),
    card: {
      title: text('title'),
      goal: text('goal'),
      work: work(fields['work'], repoPath),
      ...optional('template'),
      ...optional('agent'),
    },
  };
}

function work(value: unknown, repoPath: string): CardWork {
  if (value === undefined || value === 'repo') return { kind: 'repo', repoPath };
  if (value === 'general') return { kind: 'general' };
  throw new Error('has "work" other than "repo" or "general"');
}
