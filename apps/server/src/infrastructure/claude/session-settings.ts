import { join } from 'node:path';

export interface SessionSettingsInput {
  /** The repo whose worktree the task works in; absent for general work, which has no git. */
  readonly repoPath?: string;
  readonly worktreePath: string;
  readonly npmCache: string;
  /** The agent's own config folder (`XDG_CONFIG_HOME`), so tools never read the user's. */
  readonly configHome: string;
  readonly tools: readonly string[];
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

/** The agent's tools, plus Write and Edit for general work. */
export function sessionTools(tools: readonly string[], work: 'repo' | 'general'): string[] {
  return work === 'general' ? [...new Set([...tools, ...FOLDER_TOOLS])] : [...tools];
}

/**
 * The per-task settings file: sandbox and permission rules, as the runner skill describes them. Repo work may
 * write to the repo's `.git`, for commits from its worktree; general work may write anywhere in its folder.
 */
export function sessionSettings(input: SessionSettingsInput): object {
  const writable = input.repoPath === undefined ? input.worktreePath : join(input.repoPath, '.git');
  const ownFolders = input.repoPath === undefined ? [input.worktreePath] : [input.worktreePath, writable];
  const readable = [...ownFolders, input.npmCache, input.configHome];
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: true,
      network: { allowedDomains: ['registry.npmjs.org'], allowLocalBinding: true },
      filesystem: {
        denyRead: ['~/'],
        allowRead: readable,
        allowWrite: [writable, input.npmCache],
      },
    },
    permissions: {
      allow: allowRules(input.tools, input.worktreePath, readable),
      deny: ['Bash(git push *)', ...WEB_TOOLS.filter((tool) => !input.tools.includes(tool))],
    },
  };
}

export interface SessionArgsInput {
  readonly prompt: string;
  readonly sessionId: string;
  readonly settingsPath: string;
  readonly tools: readonly string[];
  /** Continue the session with this id instead of starting a new one. */
  readonly resume: boolean;
  readonly maxTurns: number;
  /** Claude Code's default when absent. */
  readonly model?: string;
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
    '{"mcpServers":{}}',
    '--tools',
    input.tools.join(','),
    '--max-turns',
    String(input.maxTurns),
    ...(input.model === undefined ? [] : ['--model', input.model]),
  ];
}

/**
 * Git identity for the agent's commits, which wins over anything the agent tries to set, and its own cache and
 * config folders, so git and npm never reach for the user's (which the sandbox would refuse to read).
 */
export function agentEnv(agent: string, folders: { npmCache: string; configHome: string }): Record<string, string> {
  const email = `${agent}@agent-board.local`;
  return {
    GIT_AUTHOR_NAME: agent,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: agent,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_GLOBAL: '/dev/null',
    npm_config_cache: folders.npmCache,
    XDG_CONFIG_HOME: folders.configHome,
  };
}
