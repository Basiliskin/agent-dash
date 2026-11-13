import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TemplateCatalog, UnknownTemplateError, type Template } from '../application/ports.js';

const TEMPLATE_FILE = /^([a-z][a-z0-9-]*)\.json$/;

/**
 * Reads chain templates from `templates/<name>.json`. Never writes them. Each file holds a one-line
 * `summary` and `tasks`: a list of `{ "agent", "title" }` in the order the chain runs them.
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
  return { summary, tasks: tasks.map((t) => ({ agent: t.agent, title: t.title })) };
}

function isTask(value: unknown): value is { agent: string; title: string } {
  const task = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return typeof task['agent'] === 'string' && typeof task['title'] === 'string';
}
