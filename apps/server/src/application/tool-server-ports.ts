// Tool servers (MCP servers) as the application sees them, and the catalog that reads their files.

/**
 * A tool server (an MCP server) an agent's sessions may use, as the user described it in its file, with its
 * secrets read from the server's environment. It runs on this machine (`local`) or is reached at a URL (`remote`).
 */
export type ToolServer = LocalToolServer | RemoteToolServer;

interface ToolServerBase {
  readonly name: string;
  /** The server's tools agents may call; the session is denied every other one. */
  readonly tools: readonly string[];
  /** Off until a project ticks it on; otherwise every agent that names it gets it, on every card. */
  readonly perProject: boolean;
}

/** A server the session starts on this machine, from `command`. */
export interface LocalToolServer extends ToolServerBase {
  readonly kind: 'local';
  readonly command: string;
  /** May hold `{{port}}`, the task's own port, and `{{outputDir}}`, a folder of the task's for files it writes. */
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** A server the session reaches at `url`, over streamable HTTP or server-sent events. */
export interface RemoteToolServer extends ToolServerBase {
  readonly kind: 'remote';
  readonly type: 'http' | 'sse';
  readonly url: string;
  /** Header values, read from the server's environment like a local server's `env`. */
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * A tool server file, or why it cannot be used. A broken file still says whether it is per-project when that much
 * could be read, so a project that has not ticked it never fails on it.
 */
export type ToolServerFile =
  { name: string; server: ToolServer } | { name: string; problem: string; perProject?: boolean };

export abstract class ToolServerCatalog {
  /** Every tool server file, by name. */
  abstract list(): Promise<ToolServerFile[]>;
}

/** Whether a server is told the task's port, so the task needs one. */
export function usesPort(server: ToolServer): boolean {
  return server.kind === 'local' && server.args.some((arg) => arg.includes('{{port}}'));
}
