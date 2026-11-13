import { join } from 'node:path';

export interface SessionSettingsInput {
  readonly repoPath: string;
  readonly worktreePath: string;
  readonly npmCache: string;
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
        allowRead: [input.worktreePath, gitDir, input.npmCache],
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
}

/** The `claude` command-line flags every session gets. */
export function sessionArgs(input: SessionArgsInput): string[] {
  return [
    '-p',
    input.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--session-id',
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
  ];
}

/** Git identity for the agent's commits. These win over anything the agent tries to set. */
export function agentEnv(agent: string, npmCache: string): Record<string, string> {
  const email = `${agent}@agent-board.local`;
  return {
    GIT_AUTHOR_NAME: agent,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: agent,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_GLOBAL: '/dev/null',
    npm_config_cache: npmCache,
  };
}
