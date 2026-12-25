import { isAbsolute, join, normalize } from 'node:path';
import {
  ToolchainCatalog,
  type Toolchain,
  type ToolchainBuildFolder,
  type ToolchainFile,
  type ToolchainInstall,
  type ToolchainMigrate,
} from '../application/toolchain-ports.js';
import { asFields, descriptionOf, envTexts, isTextList, readJsonFiles, VARIABLE } from './json-files.js';

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Reads toolchains from `toolchains/<name>.json`. Never writes them. A file holds a `description`; the folders and
 * files agents may `read` and may `write`, each absolute or starting `~/`; the `websites` (host names) their commands
 * may reach; the variables in `env`, a value starting `~/` read as in the home folder; an `install`,
 * `{ "lock": "Cargo.lock", "command": ["cargo", "fetch"] }`, run before a task when the lock file is at the top of its worktree; a
 * `migrate`, `{ "when": "artisan", "newEnv": [...], "command": [...] }`, run after the installs for a task that got a
 * service, `newEnv` first when its `.env` was made from `.env.example`; and a `buildFolder`,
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

  list(): Promise<ToolchainFile[]> {
    return readJsonFiles(this.toolchainsDir, (name, fields) => ({ toolchain: this.toolchain(name, fields) }));
  }

  private toolchain(name: string, fields: Record<string, unknown>): Toolchain {
    const { read = [], write = [], env = {}, install, migrate, buildFolder, unixSockets } = fields;
    return {
      name,
      ...descriptionOf(fields),
      read: this.folders('read', read),
      write: this.folders('write', write),
      websites: hosts(fields['websites'] ?? []),
      env: variables(env, this.home),
      ...(install === undefined ? {} : { install: installOf(install) }),
      ...(migrate === undefined ? {} : { migrate: migrateOf(migrate) }),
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
  return {
    lock,
    ...commandOf(command, '"install" needs "command": the program and its arguments, such as ["cargo", "fetch"]'),
  };
}

function migrateOf(value: unknown): ToolchainMigrate {
  const { when, newEnv, command } = asFields(value, 'migrate');
  if (typeof when !== 'string' || when === '' || when.includes('/')) {
    throw new Error('"migrate" needs "when": the file at the top of the repo that starts it, such as "artisan"');
  }
  const migrate = commandOf(
    command,
    '"migrate" needs "command": the program and its arguments, such as ["php", "artisan", "migrate"]',
  );
  if (newEnv === undefined) return { when, ...migrate };
  const fresh = commandOf(
    newEnv,
    '"migrate" has "newEnv", which must be the program and its arguments, such as ["php", "artisan", "key:generate"]',
  );
  return { when, newEnv: fresh, ...migrate };
}

/** A program and its arguments from a list of text, or the problem when it is not one. */
function commandOf(value: unknown, problem: string): { command: string; args: string[] } {
  if (!isTextList(value) || value.length === 0 || value[0] === '') throw new Error(problem);
  const [program = '', ...args] = value;
  return { command: program, args };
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
  return Object.fromEntries(envTexts(value).map(([key, v]) => [key, v.startsWith('~/') ? join(home, v.slice(2)) : v]));
}
