import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { ToolServerCatalog, type ToolServer, type ToolServerFile } from '../application/ports.js';
import { AGENT_NAME } from './file-agent-catalog.js';

/**
 * Reads tool servers from `tools/<name>.json`. Never writes them. Each file holds the server's `command` (a path
 * relative to the board's folder, or a command on the PATH), its `args`, the `tools` agents may call and, in `env`,
 * the environment variables it gets, each named by the server environment variable that holds its value, as a
 * webhook names its secret. A file that cannot be read, or whose variable is not set, is listed with the reason.
 */
export class FileToolServerCatalog extends ToolServerCatalog {
  constructor(
    private readonly toolsDir: string,
    /** Where relative commands start: the board's own folder. */
    private readonly baseDir: string,
    private readonly env: Record<string, string | undefined>,
  ) {
    super();
  }

  async list(): Promise<ToolServerFile[]> {
    const entries = await readdir(this.toolsDir).catch(() => []);
    const names = entries.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length));
    return Promise.all(
      names
        .filter((name) => AGENT_NAME.test(name))
        .sort()
        .map((name) => this.read(name)),
    );
  }

  private async read(name: string): Promise<ToolServerFile> {
    try {
      const fields = JSON.parse(await readFile(join(this.toolsDir, `${name}.json`), 'utf8')) as unknown;
      return { name, server: this.server(name, fields) };
    } catch (error) {
      return {
        name,
        problem: error instanceof SyntaxError ? `it is not JSON: ${error.message}` : (error as Error).message,
      };
    }
  }

  private server(name: string, json: unknown): ToolServer {
    const fields = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
    const { command, args = [], tools, env = {} } = fields;
    if (typeof command !== 'string' || command === '') throw new Error('it needs "command": the program to run');
    if (!isTextList(args)) throw new Error('"args" must be a list of text');
    if (!isTextList(tools) || tools.length === 0) throw new Error('it needs "tools": the tools agents may call');
    return { name, command: this.path(command), args, tools, env: this.secrets(env) };
  }

  /** A command with a folder in it is a path from the board's folder; a bare name is looked up on the PATH. */
  private path(command: string): string {
    return isAbsolute(command) || !command.includes('/') ? command : resolve(this.baseDir, command);
  }

  private secrets(env: unknown): Record<string, string> {
    if (typeof env !== 'object' || env === null || Array.isArray(env)) {
      throw new Error('"env" must map each variable to the server environment variable holding its value');
    }
    return Object.fromEntries(
      Object.entries(env as Record<string, unknown>).map(([key, from]) => {
        const value = typeof from === 'string' ? this.env[from] : undefined;
        if (value === undefined || value === '') {
          throw new Error(`its variable ${key} needs ${String(from)} set in the server's environment`);
        }
        return [key, value];
      }),
    );
  }
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}
