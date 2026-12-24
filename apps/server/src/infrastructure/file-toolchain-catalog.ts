import { readFile } from 'node:fs/promises';
import { isAbsolute, join, normalize } from 'node:path';
import {
  ToolchainCatalog,
  type Toolchain,
  type ToolchainBuildFolder,
  type ToolchainFile,
  type ToolchainInstall,
} from '../application/toolchain-ports.js';
import { jsonFileNames } from './json-files.js';

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Reads toolchains from `toolchains/<name>.json`. Never writes them. A file holds a `description`; the folders and
 * files agents may `read` and may `write`, each absolute or starting `~/`; the `websites` (host names) their commands
 * may reach; the variables in `env`, a value starting `~/` read as in the home folder; an `install`,
 * `{ "lock": "Cargo.lock", "command": ["cargo", "fetch"] }`, run before a task when the lock file is at the top of its worktree; and a `buildFolder`,
 * `{ "variable", "shared", "perTask" }`; and `unixSockets`, `true` to let the tools use Unix sockets in the task's
 * own socket folder; and a `startHint`, one line telling agents how to start the app, with `{{port}}` for the task's
 * port. No folder may be the home folder itself or hold it: a toolchain names
 * what it opens. A file that cannot be read is listed with the reason.
 */
export class FileToolchainCatalog extends ToolchainCatalog {
  constructor(
    private readonly toolchainsDir: string,
    /** The user's home folder, which `~/` stands for. */
    private readonly home: string,
  ) {
    super();
  }

  async list(): Promise<ToolchainFile[]> {
    return Promise.all((await jsonFileNames(this.toolchainsDir)).map((name) => this.read(name)));
  }

  private async read(name: string): Promise<ToolchainFile> {
    try {
      const json = JSON.parse(await readFile(join(this.toolchainsDir, `${name}.json`), 'utf8')) as unknown;
      if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('it must be an object');
      return { name, toolchain: this.toolchain(name, json as Record<string, unknown>) };
    } catch (error) {
      const problem = error instanceof SyntaxError ? `it is not JSON: ${error.message}` : (error as Error).message;
      return { name, problem };
    }
  }

  private toolchain(name: string, fields: Record<string, unknown>): Toolchain {
    const { description, read = [], write = [], env = {}, install, buildFolder, unixSockets } = fields;
    if (description !== undefined && typeof description !== 'string') throw new Error('"description" must be text');
    return {
      name,
      ...(description === undefined ? {} : { description }),
      read: this.folders('read', read),
      write: this.folders('write', write),
      websites: hosts(fields['websites'] ?? []),
      env: variables(env, this.home),
      ...(install === undefined ? {} : { install: installOf(install) }),
      ...(buildFolder === undefined ? {} : { buildFolder: this.buildFolder(buildFolder) }),
      ...socketsOf(unixSockets),
      ...startHintOf(fields['startHint']),
    };
  }

  private folders(field: string, value: unknown): string[] {
    if (!isTextList(value)) throw new Error(`"${field}" must be a list of folders`);
    return value.map((path) => this.folder(field, path));
  }

  /** A folder as an absolute path, `~/` read as the home folder. Neither the home folder nor anything above it. */
  private folder(field: string, path: string): string {
    const absolute = normalize(path.startsWith('~/') ? join(this.home, path.slice(2)) : path).replace(/\/+$/, '');
    if (absolute === '' || `${this.home}/`.startsWith(`${absolute}/`)) {
      throw new Error(`"${field}" has ${path}, which holds the whole home folder: name the folders the tools use`);
    }
    if (!isAbsolute(absolute)) throw new Error(`"${field}" has ${path}: a folder must be absolute or start with ~/`);
    return absolute;
  }

  private buildFolder(value: unknown): ToolchainBuildFolder {
    const { variable, shared, perTask } = asFields(value, 'buildFolder');
    if (typeof variable !== 'string' || !VARIABLE.test(variable)) {
      throw new Error('"buildFolder" needs "variable": the variable the build tool reads its folder from');
    }
    if (typeof shared !== 'string') throw new Error('"buildFolder" needs "shared": the folder every task shares');
    if (typeof perTask !== 'string' || perTask === '' || isAbsolute(perTask) || perTask.split('/').includes('..')) {
      throw new Error('"buildFolder" needs "perTask": a folder inside the worktree, such as "target"');
    }
    return { variable, shared: this.folder('buildFolder', shared), perTask };
  }
}

function hosts(value: unknown): string[] {
  if (!isTextList(value) || value.some((w) => !HOST.test(w))) {
    throw new Error('"websites" must be a list of host names, such as "crates.io"');
  }
  return value;
}

function installOf(value: unknown): ToolchainInstall {
  const { lock, command } = asFields(value, 'install');
  if (typeof lock !== 'string' || lock === '' || lock.includes('/')) {
    throw new Error('"install" needs "lock": the lock file at the top of the repo, such as "Cargo.lock"');
  }
  if (!isTextList(command) || command.length === 0 || command[0] === '') {
    throw new Error('"install" needs "command": the program and its arguments, such as ["cargo", "fetch"]');
  }
  const [program = '', ...args] = command;
  return { lock, command: program, args };
}

/** `unixSockets: true` when the file turns them on; nothing when it is false or missing. */
function socketsOf(value: unknown): { unixSockets?: true } {
  if (value !== undefined && typeof value !== 'boolean') throw new Error('"unixSockets" must be true or false');
  return value === true ? { unixSockets: true } : {};
}

/** The hint as written; nothing when it is missing. */
function startHintOf(value: unknown): { startHint?: string } {
  if (value === undefined) return {};
  if (typeof value !== 'string' || /[\r\n]/.test(value) || !value.includes('{{port}}')) {
    throw new Error('"startHint" must be one line of text with {{port}}, the task\'s port');
  }
  return { startHint: value };
}

function variables(value: unknown, home: string): Record<string, string> {
  const fields = asFields(value, 'env');
  const entries = Object.entries(fields);
  if (entries.some(([key, v]) => !VARIABLE.test(key) || typeof v !== 'string')) {
    throw new Error('"env" must map each variable name to its text');
  }
  const texts = entries as [string, string][];
  return Object.fromEntries(texts.map(([key, v]) => [key, v.startsWith('~/') ? join(home, v.slice(2)) : v]));
}

function asFields(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`"${field}" must be an object`);
  return value as Record<string, unknown>;
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}
