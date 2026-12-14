import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChainStep } from '@agent-board/events';
import { TemplateCatalog, UnknownTemplateError, type Template } from '../application/ports.js';

const TEMPLATE_FILE = /^([a-z][a-z0-9-]*)\.json$/;

/**
 * Reads chain templates from `templates/<name>.json`, and writes a new one the user composed; it never changes or
 * deletes a file that is there. Each file holds a one-line
 * `summary` and `tasks`: a list of `{ "agent", "title" }` in the order the chain runs them. A task may be a
 * checkpoint (`"checkpoint": true`), after which the next task starts fresh unless `"then": "continue"`.
 * `"setsUpProject": true` makes its repo cards set up their project (`setup.json`).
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

  /** Writes the file as a person would, checked as the reader checks it; `wx` refuses a file already there. */
  async create(template: Template): Promise<void> {
    if (!TEMPLATE_FILE.test(`${template.name}.json`)) throw new UnknownTemplateError(template.name);
    const json = { summary: template.summary, tasks: template.tasks.map(fileTask) };
    readTemplate(json, template.name);
    await mkdir(this.templatesDir, { recursive: true });
    await writeFile(join(this.templatesDir, `${template.name}.json`), `${JSON.stringify(json, null, 2)}\n`, {
      flag: 'wx',
    });
  }
}

/** A task as the file holds it: a checkpoint is `true`, with `"then": "continue"` only when it continues. */
function fileTask({ agent, title, checkpoint }: ChainStep): Record<string, unknown> {
  if (checkpoint === undefined) return { agent, title };
  return { agent, title, checkpoint: true, ...(checkpoint === 'continue' ? { then: 'continue' } : {}) };
}

function readTemplate(config: unknown, name: string): Omit<Template, 'name'> {
  const fields = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const { summary, tasks, setsUpProject } = fields;
  if (typeof summary !== 'string') throw new Error(`templates/${name}.json needs "summary": a line of text`);
  if (!Array.isArray(tasks) || tasks.length === 0 || !tasks.every(isTask)) {
    throw new Error(`templates/${name}.json needs "tasks": a list of { "agent", "title" }`);
  }
  if (setsUpProject !== undefined && typeof setsUpProject !== 'boolean') {
    throw new Error(`templates/${name}.json: "setsUpProject" is true or false`);
  }
  return { summary, tasks: tasks.map((t) => step(t, name)), ...(setsUpProject === true ? { setsUpProject } : {}) };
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
