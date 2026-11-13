import { describe, expect, it } from 'vitest';
import { agentEnv, sessionArgs, sessionSettings } from './session-settings.js';

describe('sessionSettings', () => {
  const base = { repoPath: '/r', worktreePath: '/wt', npmCache: '/cache' };

  it('sandboxes the session to its worktree and the repo’s git folder, and denies push and the web', () => {
    expect(sessionSettings({ ...base, tools: ['Bash', 'Read'] })).toEqual({
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        autoAllowBashIfSandboxed: true,
        network: { allowedDomains: ['registry.npmjs.org'] },
        filesystem: {
          denyRead: ['~/'],
          allowRead: ['/wt', '/r/.git', '/cache'],
          allowWrite: ['/r/.git', '/cache'],
        },
      },
      permissions: { allow: ['Bash', 'Read'], deny: ['Bash(git push *)', 'WebFetch', 'WebSearch'] },
    });
  });

  it('leaves a web tool out of the deny list when the agent’s profile allows it', () => {
    const settings = sessionSettings({ ...base, tools: ['Read', 'WebFetch'] }) as { permissions: { deny: string[] } };
    expect(settings.permissions.deny).toEqual(['Bash(git push *)', 'WebSearch']);
  });
});

describe('sessionArgs', () => {
  it('runs headless, isolated from the user’s own setup, with only the profile’s tools', () => {
    const args = sessionArgs({ prompt: 'Do it', sessionId: 's1', settingsPath: '/s.json', tools: ['Bash', 'Read'] });
    expect(args.slice(0, 2)).toEqual(['-p', 'Do it']);
    expect(args.join(' ')).toContain('--output-format stream-json --verbose --session-id s1 --permission-mode dontAsk');
    expect(args.join(' ')).toContain('--settings /s.json --setting-sources project,local --strict-mcp-config');
    expect(args.slice(-3)).toEqual(['{"mcpServers":{}}', '--tools', 'Bash,Read']);
  });
});

describe('agentEnv', () => {
  it('makes the agent the author and committer and points npm at the allowed cache', () => {
    expect(agentEnv('builder', '/cache')).toEqual({
      GIT_AUTHOR_NAME: 'builder',
      GIT_AUTHOR_EMAIL: 'builder@agent-board.local',
      GIT_COMMITTER_NAME: 'builder',
      GIT_COMMITTER_EMAIL: 'builder@agent-board.local',
      GIT_CONFIG_GLOBAL: '/dev/null',
      npm_config_cache: '/cache',
    });
  });
});
