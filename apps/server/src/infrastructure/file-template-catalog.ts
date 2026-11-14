import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChainStep } from '@agent-board/events';
import { TemplateCatalog, UnknownTemplateError, type Template } from '../application/ports.js';

const TEMPLATE_FILE = /^([a-z][a-z0-9-]*)\.json$/;

/**
 * Reads chain templates from `templates/<name>.json`. Never writes them. Each file holds a one-line
 * `summary` and `tasks`: a list of `{ "agent", "title" }` in the order the chain runs them. A task may be a
 * checkpoint (`"checkpoint": true`), after which the next task starts fresh unless `"then": "continue"`.
 */
export class FileTemplateCatalog extends TemplateCatalog {
  constructor(private readonly templatesDir: string) {
    super();
  }

  async list(): Promise<Template[]> {
    const files = await readdir(this.templatesDir).catch(() => []);
    const names = files.flatMap((file) => TEMPLATE_FILE.exec(file)?.slice(1, 2) ?? []);
    return Promise.all(names.sort().map((name) => this.template(name)));
  }

  async template(name: string): Promise<Template> {
    if (!TEMPLATE_FILE.test(`${name}.json`)) throw new UnknownTemplateError(name);
    const json = await readFile(join(this.templatesDir, `${name}.json`), 'utf8').catch((error: unknown) => {
      throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new UnknownTemplateError(name) : error;
    });
    return { name, ...readTemplate(JSON.parse(json) as unknown, name) };
  }
}

function readTemplate(config: unknown, name: string): Omit<Template, 'name'> {
  const fields = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const { summary, tasks } = fields;
  if (typeof summary !== 'string') throw new Error(`templates/${name}.json needs "summary": a line of text`);
  if (!Array.isArray(tasks) || tasks.length === 0 || !tasks.every(isTask)) {
    throw new Error(`templates/${name}.json needs "tasks": a list of { "agent", "title" }`);
  }
  return { summary, tasks: tasks.map((t) => step(t, name)) };
}

function isTask(value: unknown): value is Record<string, unknown> & { agent: string; title: string } {
  const task = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return typeof task['agent'] === 'string' && typeof task['title'] === 'string';
}

/** One task of the chain, and whether it is a checkpoint and what follows it. */
function step(task: Record<string, unknown> & { agent: string; title: string }, name: string): ChainStep {
  const { agent, title, checkpoint, then } = task;
  if (checkpoint !== undefined && typeof checkpoint !== 'boolean') {
    throw new Error(`templates/${name}.json: "checkpoint" is true or false`);
  }
  if (then !== undefined && (checkpoint !== true || (then !== 'fresh' && then !== 'continue'))) {
    throw new Error(`templates/${name}.json: "then" is "fresh" or "continue", on a task with "checkpoint": true`);
  }
  return { agent, title, ...(checkpoint === true ? { checkpoint: then ?? 'fresh' } : {}) };
}
