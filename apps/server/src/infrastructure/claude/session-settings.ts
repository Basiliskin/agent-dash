import { join } from 'node:path';
import type { ToolchainAccess } from '../../application/toolchain-ports.js';
import type { ToolServer } from '../../application/tool-server-ports.js';

export interface SessionSettingsInput {
  /** The repo whose worktree the task works in; absent for general work, which has no git. */
  readonly repoPath?: string;
  readonly worktreePath: string;
  readonly npmCache: string;
  /** The agent's own config folder (`XDG_CONFIG_HOME`), so tools never read the user's. */
  readonly configHome: string;
  readonly tools: readonly string[];
  /** The session's tool servers: only the tools each file lists are allowed. */
  readonly servers?: readonly ToolServer[];
  /** The card's attachment folder, which the agent may read but not write. */
  readonly attachments?: string;
  /** The agent's own skills folder, which its sessions may read (to run a skill's scripts) but not write. */
  readonly skills?: string;
  /** The folders and websites the project's toolchains open, beside the sandbox's own. */
  readonly toolchain?: ToolchainAccess;
  /** The one folder where the task's tools may bind and connect Unix sockets; none anywhere when absent. */
  readonly unixSocketDir?: string;
}

/**
 * The task's socket folder: the folder Claude Code makes for itself inside the task's temp folder, `claude-<uid>`.
 * Never the temp folder itself, which holds Claude Code's own control socket (`cc-socks/`), nor the `/tmp/claude-<uid>`
 * every session of the user shares.
 */
export function socketFolder(tmpDir: string, uid: number): string {
  return join(tmpDir, `claude-${String(uid)}`);
}

const WEB_TOOLS = ['WebFetch', 'WebSearch'];

/** Tools that write files. They run outside the sandbox, so their permission is limited to the task's own folder. */
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

/** Tools that read files, also outside the sandbox, so limited to the folders the sandbox lets Bash read. */
const READ_TOOLS = ['Read', 'Glob', 'Grep'];

/**
 * The permission rules for the agent's tools. A file tool is allowed only under the task's worktree or folder
 * (`Edit(//<path>/**)` covers every file tool), and a read tool only under the folders it may read
 * (`Read(//<path>/**)` covers Read, Glob and Grep); anywhere else, `dontAsk` denies it.
 */
function allowRules(tools: readonly string[], worktreePath: string, readable: readonly string[]): string[] {
  const has = (group: string[]) => tools.some((tool) => group.includes(tool));
  return [
    ...tools.filter((tool) => !FILE_TOOLS.includes(tool) && !READ_TOOLS.includes(tool)),
    ...(has(FILE_TOOLS) ? [`Edit(/${worktreePath}/**)`] : []),
    ...(has(READ_TOOLS) ? readable.map((path) => `Read(/${path}/**)`) : []),
  ];
}

/** The tools every general-work task gets, whatever its agent's profile says, to write in the card's folder. */
const FOLDER_TOOLS = ['Write', 'Edit'];

/** The agent's tools, plus Write and Edit for general work, and Skill for an agent with skills of its own. */
export function sessionTools(tools: readonly string[], work: 'repo' | 'general', skills = false): string[] {
  const extra = [...(work === 'general' ? FOLDER_TOOLS : []), ...(skills ? ['Skill'] : [])];
  return [...new Set([...tools, ...extra])];
}

/**
 * The per-task settings file: sandbox and permission rules, as the runner skill describes them. Repo work may
 * write to the repo's `.git`, for commits from its worktree; general work may write anywhere in its folder.
 */
export function sessionSettings(input: SessionSettingsInput): object {
  const writable = input.repoPath === undefined ? input.worktreePath : join(input.repoPath, '.git');
  const ownFolders = input.repoPath === undefined ? [input.worktreePath] : [input.worktreePath, writable];
  const extra = [input.attachments, input.skills].filter((path) => path !== undefined);
  const toolchain = input.toolchain ?? { read: [], write: [], websites: [] };
  const readable = [...ownFolders, input.npmCache, input.configHome, ...extra, ...toolchain.read, ...toolchain.write];
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: true,
      network: {
        allowedDomains: ['registry.npmjs.org', ...toolchain.websites],
        allowLocalBinding: true,
        // One folder of the task's own, never `allowAllUnixSockets`, which would open Docker's or the SSH agent's.
        ...(input.unixSocketDir === undefined ? {} : { allowUnixSockets: [input.unixSocketDir] }),
      },
      filesystem: {
        denyRead: ['~/'],
        allowRead: readable,
        allowWrite: [writable, input.npmCache, ...toolchain.write],
      },
    },
    permissions: {
      allow: [...allowRules(input.tools, input.worktreePath, readable), ...serverRules(input.servers ?? [])],
      deny: ['Bash(git push *)', ...WEB_TOOLS.filter((tool) => !input.tools.includes(tool))],
    },
  };
}

/** One allow rule for each tool a server's file lists; `dontAsk` denies the server's other tools. */
function serverRules(servers: readonly ToolServer[]): string[] {
  return servers.flatMap((server) => server.tools.map((tool) => `mcp__${server.name}__${tool}`));
}

/** No tool servers: the session gets none of the user's own. */
export const NO_SERVERS = '{"mcpServers":{}}';

/**
 * The `--mcp-config` contents for the session's tool servers, with `{{port}}` and `{{outputDir}}` in a local server's
 * arguments replaced by the task's own. A remote server gets its type, URL and headers as they are.
 */
export function mcpConfig(servers: readonly ToolServer[], task: { port?: number; outputDir: string }): string {
  const fill = (arg: string) =>
    arg
      .replaceAll('{{port}}', task.port === undefined ? '' : String(task.port))
      .replaceAll('{{outputDir}}', task.outputDir);
  const entries = servers.map((s) => [
    s.name,
    s.kind === 'local'
      ? { command: s.command, args: s.args.map(fill), env: { ...s.env } }
      : { type: s.type, url: s.url, headers: { ...s.headers } },
  ]);
  return JSON.stringify({ mcpServers: Object.fromEntries(entries) as object });
}

export interface SessionArgsInput {
  readonly prompt: string;
  readonly sessionId: string;
  readonly settingsPath: string;
  /** The `--mcp-config` value: a file holding the session's tool servers, or `NO_SERVERS`. */
  readonly mcpConfig: string;
  readonly tools: readonly string[];
  /** Continue the session with this id instead of starting a new one. */
  readonly resume: boolean;
  readonly maxTurns: number;
  /** Claude Code's default when absent. */
  readonly model?: string;
  /** The agent's folder, loaded as a plugin so the skills under its `skills/` reach the session. */
  readonly pluginDir?: string;
}

/** The `claude` command-line flags every session gets. */
export function sessionArgs(input: SessionArgsInput): string[] {
  return [
    '-p',
    input.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    input.resume ? '--resume' : '--session-id',
    input.sessionId,
    '--permission-mode',
    'dontAsk',
    '--settings',
    input.settingsPath,
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
    '--mcp-config',
    input.mcpConfig,
    '--tools',
    input.tools.join(','),
    '--max-turns',
    String(input.maxTurns),
    ...(input.model === undefined ? [] : ['--model', input.model]),
    ...(input.pluginDir === undefined ? [] : ['--plugin-dir', input.pluginDir]),
  ];
}

/**
 * Git identity for the agent's commits, which wins over anything the agent tries to set, and its own cache and
 * config folders, so git, npm and Composer never reach for the user's (which the sandbox would refuse to read).
 * Composer needs its own variable, as it prefers an existing `~/.composer` to `XDG_CONFIG_HOME`. A board the
 * agent starts from its worktree reads no env file: not the user's, which the sandbox refuses, nor one the server names.
 * The task's own temp folder (`CLAUDE_CODE_TMPDIR`), where Claude Code keeps its own files for the task; Claude Code
 * 2.1.353 still gives Bash the shared `/tmp/claude-<uid>` as `$TMPDIR`. With `socketDir`, `AGENT_BOARD_SOCKET_DIR`
 * names the folder where the task's tools may use Unix sockets, for `TMPDIR=$AGENT_BOARD_SOCKET_DIR <command>`.
 */
export function agentEnv(
  agent: string,
  folders: { npmCache: string; configHome: string; tmpDir: string; socketDir?: string },
): Record<string, string> {
  const email = `${agent}@agent-board.local`;
  return {
    GIT_AUTHOR_NAME: agent,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: agent,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_GLOBAL: '/dev/null',
    npm_config_cache: folders.npmCache,
    XDG_CONFIG_HOME: folders.configHome,
    COMPOSER_HOME: folders.configHome,
    AGENT_BOARD_ENV_FILE: '/dev/null',
    CLAUDE_CODE_TMPDIR: folders.tmpDir,
    ...(folders.socketDir === undefined ? {} : { AGENT_BOARD_SOCKET_DIR: folders.socketDir }),
  };
}
