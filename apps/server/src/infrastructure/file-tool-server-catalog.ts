import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import {
  ToolServerCatalog,
  type LocalToolServer,
  type RemoteToolServer,
  type ToolServer,
  type ToolServerFile,
} from '../application/tool-server-ports.js';
import { PASSWORD_HASH_VARIABLE, withoutPasswordHash } from '../domain/remote-access.js';
import { jsonFileNames } from './json-files.js';

/**
 * Reads tool servers from `tools/<name>.json`. Never writes them. A local server's file holds its `command` (a path
 * relative to the board's folder, or a command on the PATH), its `args` and, in `env`, the environment variables it
 * gets, each named by the server environment variable that holds its value, as a webhook names its secret. A remote
 * server's file holds its `url`, its `type` (`http` or `sse`) and, in `headers`, the headers it is sent, named the
 * same way; `basicAuth`, `{ "user": "<variable>", "token": "<variable>" }`, sends the two as a Basic `Authorization`
 * header, as Atlassian's server takes an email and API token. Every file lists the `tools` agents may call, and `"perProject": true` makes the server off until a
 * project ticks it on. An optional `check`, a command and its arguments run from the board's folder, says whether the
 * server can work on this machine, as Playwright's needs its browser installed: when it fails, its output is the
 * reason. A file that cannot be read, whose variable is not set, or whose check fails, is listed with the reason.
 * The network is never checked.
 */
export class FileToolServerCatalog extends ToolServerCatalog {
  constructor(
    private readonly toolsDir: string,
    /** Where relative commands start: the board's own folder. */
    private readonly baseDir: string,
    env: Record<string, string | undefined>,
  ) {
    super();
    // An agent given the server would get the password hash, and could sign its own login: no file may name it.
    this.env = withoutPasswordHash(env);
  }

  private readonly env: Record<string, string | undefined>;

  async list(): Promise<ToolServerFile[]> {
    return Promise.all((await jsonFileNames(this.toolsDir)).map((name) => this.read(name)));
  }

  private async read(name: string): Promise<ToolServerFile> {
    let fields: Record<string, unknown> = {};
    try {
      const json = JSON.parse(await readFile(join(this.toolsDir, `${name}.json`), 'utf8')) as unknown;
      fields = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
      const server = this.server(name, fields);
      await this.check(fields['check']);
      return { name, server };
    } catch (error) {
      const problem = error instanceof SyntaxError ? `it is not JSON: ${error.message}` : (error as Error).message;
      return { name, problem, ...(fields['perProject'] === true ? { perProject: true } : {}) };
    }
  }

  private server(name: string, fields: Record<string, unknown>): ToolServer {
    const { command, url, tools, perProject = false } = fields;
    if (typeof perProject !== 'boolean') throw new Error('"perProject" must be true or false');
    if (!isTextList(tools) || tools.length === 0) throw new Error('it needs "tools": the tools agents may call');
    if (command !== undefined && url !== undefined) {
      throw new Error('it has both "command" and "url": a server is run here or reached at a URL, not both');
    }
    const base = { name, tools, perProject };
    return url === undefined ? this.local(base, fields) : this.remote(base, fields);
  }

  private local(
    base: Pick<ToolServer, 'name' | 'tools' | 'perProject'>,
    fields: Record<string, unknown>,
  ): LocalToolServer {
    const { command, args = [], env = {} } = fields;
    if (typeof command !== 'string' || command === '') {
      throw new Error('it needs "command" (the program to run) or "url" (the server to reach)');
    }
    if (!isTextList(args)) throw new Error('"args" must be a list of text');
    return { ...base, kind: 'local', command: this.path(command), args, env: this.secrets('env', 'variable', env) };
  }

  private remote(
    base: Pick<ToolServer, 'name' | 'tools' | 'perProject'>,
    fields: Record<string, unknown>,
  ): RemoteToolServer {
    const { url, type, headers = {}, basicAuth } = fields;
    if (typeof url !== 'string' || !isWebAddress(url)) throw new Error('"url" must be an http or https address');
    if (type !== 'http' && type !== 'sse') throw new Error('"type" must be "http" or "sse" for a server at a URL');
    if (fields['args'] !== undefined || fields['env'] !== undefined) {
      throw new Error('"args" and "env" are for a server run here, not one at a URL');
    }
    const sent = this.secrets('headers', 'header', headers);
    const auth = basicAuth === undefined ? {} : { Authorization: this.basic(basicAuth) };
    return { ...base, kind: 'remote', type, url, headers: { ...sent, ...auth } };
  }

  /** `Basic` and the user and token, each read from the variable the file names, joined by a colon in base64. */
  private basic(fields: unknown): string {
    const { user, token, ...rest } = this.secrets('basicAuth', 'part', fields);
    if (user === undefined || token === undefined || Object.keys(rest).length > 0) {
      throw new Error('"basicAuth" must name the variables holding its "user" and its "token", and nothing else');
    }
    return `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`;
  }

  /** Runs the file's `check` from the board's folder; one that fails or takes too long throws its output. */
  private async check(check: unknown): Promise<void> {
    if (check === undefined) return;
    const [command, ...args] = isTextList(check) ? check : [];
    if (command === undefined || command === '') {
      throw new Error('"check" must be a list of text: the command to run and its arguments');
    }
    await new Promise<void>((done, fail) => {
      execFile(this.path(command), args, { cwd: this.baseDir, timeout: CHECK_TIMEOUT_MS }, (error, stdout, stderr) => {
        const output = `${stdout}\n${stderr}`.trim();
        if (error) fail(new Error(output === '' ? `its check failed: ${error.message}` : output));
        else done();
      });
    });
  }

  /** A command with a folder in it is a path from the board's folder; a bare name is looked up on the PATH. */
  private path(command: string): string {
    return isAbsolute(command) || !command.includes('/') ? command : resolve(this.baseDir, command);
  }

  /** Each value of `env` or `headers`, read from the server environment variable the file names for it. */
  private secrets(field: string, what: string, values: unknown): Record<string, string> {
    if (typeof values !== 'object' || values === null || Array.isArray(values)) {
      throw new Error(`"${field}" must map each ${what} to the server environment variable holding its value`);
    }
    return Object.fromEntries(
      Object.entries(values as Record<string, unknown>).map(([key, from]) => {
        if (from === PASSWORD_HASH_VARIABLE) throw new Error(`its ${what} ${key} cannot be the board's password hash`);
        const value = typeof from === 'string' ? this.env[from] : undefined;
        if (value === undefined || value === '') {
          throw new Error(`its ${what} ${key} needs ${String(from)} set in the server's environment`);
        }
        return [key, value];
      }),
    );
  }
}

const CHECK_TIMEOUT_MS = 10_000;

function isWebAddress(url: string): boolean {
  return URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}
