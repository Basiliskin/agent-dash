import { join } from 'node:path';

export interface SessionSettingsInput {
  readonly repoPath: string;
  readonly worktreePath: string;
  readonly npmCache: string;
  /** The agent's own config folder (`XDG_CONFIG_HOME`), so tools never read the user's. */
  readonly configHome: string;
  readonly tools: readonly string[];
}

const WEB_TOOLS = ['WebFetch', 'WebSearch'];

/** The per-task settings file: sandbox and permission rules, as the runner skill describes them. */
export function sessionSettings(input: SessionSettingsInput): object {
  const gitDir = join(input.repoPath, '.git');
  return {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: true,
      network: { allowedDomains: ['registry.npmjs.org'] },
      filesystem: {
        denyRead: ['~/'],
        allowRead: [input.worktreePath, gitDir, input.npmCache, input.configHome],
        allowWrite: [gitDir, input.npmCache],
      },
    },
    permissions: {
      allow: [...input.tools],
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
