import { describe, expect, it } from 'vitest';
import {
  NO_SERVERS,
  agentEnv,
  mcpConfig,
  sessionArgs,
  sessionSettings,
  sessionTools,
  socketFolder,
} from './session-settings.js';

describe('sessionSettings', () => {
  const base = { repoPath: '/r', worktreePath: '/wt', npmCache: '/cache', configHome: '/config' };

  it('lets the session use Unix sockets in its socket folder only, and never every socket', () => {
    const settings = sessionSettings({ ...base, tools: ['Bash'], unixSocketDir: '/x/claude-501' }) as {
      sandbox: { network: Record<string, unknown> };
    };
    expect(settings.sandbox.network).toEqual({
      allowedDomains: ['registry.npmjs.org'],
      allowLocalBinding: true,
      allowUnixSockets: ['/x/claude-501'],
    });
  });

  it('puts the socket folder in Claude Code’s own folder inside the task’s temp folder, never the temp folder itself', () => {
    expect(socketFolder('/tmp/agent-board/t1', 501)).toBe('/tmp/agent-board/t1/claude-501');
  });

  it('sandboxes the session to its worktree and the repo’s git folder, and denies push and the web', () => {
    expect(sessionSettings({ ...base, tools: ['Bash', 'Read'] })).toEqual({
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        autoAllowBashIfSandboxed: true,
        network: { allowedDomains: ['registry.npmjs.org'], allowLocalBinding: true },
        filesystem: {
          denyRead: ['~/'],
          allowRead: ['/wt', '/r/.git', '/cache', '/config'],
          allowWrite: ['/r/.git', '/cache'],
        },
      },
      permissions: {
        allow: ['Bash', 'Read(//wt/**)', 'Read(//r/.git/**)', 'Read(//cache/**)', 'Read(//config/**)'],
        deny: ['Bash(git push *)', 'WebFetch', 'WebSearch'],
      },
    });
  });

  it('lets the session read the card’s attachment folder, with Bash and the read tools, but never write it', () => {
    const settings = sessionSettings({
      ...base,
      tools: ['Bash', 'Read', 'Edit'],
      attachments: '/data/attachments/c1',
    }) as {
      sandbox: { filesystem: { allowRead: string[]; allowWrite: string[] } };
      permissions: { allow: string[] };
    };
    expect(settings.sandbox.filesystem.allowRead).toContain('/data/attachments/c1');
    expect(settings.sandbox.filesystem.allowWrite).not.toContain('/data/attachments/c1');
    expect(settings.permissions.allow).toContain('Read(//data/attachments/c1/**)');
    expect(settings.permissions.allow).toContain('Edit(//wt/**)');
  });

  it('opens the folders and websites the project’s toolchains name, and writes only where they say', () => {
    const toolchain = {
      read: ['/home/me/.cargo/bin'],
      write: ['/home/me/.cargo/registry'],
      websites: ['crates.io'],
      env: { CARGO_TARGET_DIR: '/x' },
    };
    const settings = sessionSettings({ ...base, tools: ['Bash', 'Read'], toolchain }) as {
      sandbox: {
        network: { allowedDomains: string[] };
        filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[] };
      };
      permissions: { allow: string[] };
    };
    expect(settings.sandbox.network.allowedDomains).toEqual(['registry.npmjs.org', 'crates.io']);
    expect(settings.sandbox.filesystem).toEqual({
      denyRead: ['~/'],
      allowRead: ['/wt', '/r/.git', '/cache', '/config', '/home/me/.cargo/bin', '/home/me/.cargo/registry'],
      allowWrite: ['/r/.git', '/cache', '/home/me/.cargo/registry'],
    });
    expect(settings.permissions.allow).toContain('Read(//home/me/.cargo/bin/**)');
  });

  it('lets the session read the agent’s skills folder, with Bash and the read tools, but never write it', () => {
    const settings = sessionSettings({ ...base, tools: ['Bash', 'Read', 'Skill'], skills: '/agents/pdf/skills' }) as {
      sandbox: { filesystem: { allowRead: string[]; allowWrite: string[] } };
      permissions: { allow: string[] };
    };
    expect(settings.sandbox.filesystem.allowRead).toContain('/agents/pdf/skills');
    expect(settings.sandbox.filesystem.allowWrite).not.toContain('/agents/pdf/skills');
    expect(settings.permissions.allow).toContain('Read(//agents/pdf/skills/**)');
    expect(settings.permissions.allow).toContain('Skill');
  });

  it('allows the file tools only under the task’s own worktree, and the read tools only where Bash may read', () => {
    const settings = sessionSettings({ ...base, tools: ['Bash', 'Glob', 'Write', 'Edit'] }) as {
      permissions: { allow: string[] };
    };
    expect(settings.permissions.allow).toEqual([
      'Bash',
      'Edit(//wt/**)',
      'Read(//wt/**)',
      'Read(//r/.git/**)',
      'Read(//cache/**)',
      'Read(//config/**)',
    ]);
  });

  it('leaves a web tool out of the deny list when the agent’s profile allows it', () => {
    const settings = sessionSettings({ ...base, tools: ['Read', 'WebFetch'] }) as { permissions: { deny: string[] } };
    expect(settings.permissions.deny).toEqual(['Bash(git push *)', 'WebSearch']);
  });
});

describe('general work', () => {
  it('lets the session read and write its folder, with no git folder', () => {
    const settings = sessionSettings({
      worktreePath: '/work/c',
      npmCache: '/cache',
      configHome: '/config',
      tools: ['Read'],
    });
    expect(settings).toMatchObject({
      sandbox: { filesystem: { allowRead: ['/work/c', '/cache', '/config'], allowWrite: ['/work/c', '/cache'] } },
    });
  });

  it('adds Write and Edit to general work’s tools once, and leaves repo work’s tools as they are', () => {
    expect(sessionTools(['Read', 'Write'], 'general')).toEqual(['Read', 'Write', 'Edit']);
    expect(sessionTools(['Read'], 'repo')).toEqual(['Read']);
  });

  it('adds Skill once for an agent with skills of its own', () => {
    expect(sessionTools(['Read'], 'repo', true)).toEqual(['Read', 'Skill']);
    expect(sessionTools(['Read', 'Skill'], 'general', true)).toEqual(['Read', 'Skill', 'Write', 'Edit']);
  });
});

describe('sessionArgs', () => {
  it('runs headless, isolated from the user’s own setup, with only the profile’s tools', () => {
    const args = sessionArgs({
      prompt: 'Do it',
      sessionId: 's1',
      settingsPath: '/s.json',
      mcpConfig: NO_SERVERS,
      tools: ['Bash', 'Read'],
      resume: false,
      maxTurns: 30,
    });
    expect(args.slice(0, 2)).toEqual(['-p', 'Do it']);
    expect(args.join(' ')).toContain('--output-format stream-json --verbose --session-id s1 --permission-mode dontAsk');
    expect(args.join(' ')).toContain('--settings /s.json --setting-sources project,local --strict-mcp-config');
    expect(args.slice(-5)).toEqual(['{"mcpServers":{}}', '--tools', 'Bash,Read', '--max-turns', '30']);
  });

  it('continues an existing session when resuming', () => {
    const args = sessionArgs({
      prompt: 'Go on',
      sessionId: 's1',
      settingsPath: '/s.json',
      mcpConfig: '/s.mcp.json',
      tools: ['Read'],
      resume: true,
      maxTurns: 30,
      model: 'sonnet',
    });
    expect(args.join(' ')).toContain('--verbose --resume s1 --permission-mode');
    expect(args.slice(-2)).toEqual(['--model', 'sonnet']);
    expect(args).not.toContain('--session-id');
    expect(args).not.toContain('--plugin-dir');
  });

  it('loads the agent’s folder as a plugin when it has skills of its own', () => {
    const args = sessionArgs({
      prompt: 'Do it',
      sessionId: 's1',
      settingsPath: '/s.json',
      mcpConfig: NO_SERVERS,
      tools: ['Read', 'Skill'],
      resume: false,
      maxTurns: 30,
      pluginDir: '/agents/pdf-forms',
    });
    expect(args.slice(-2)).toEqual(['--plugin-dir', '/agents/pdf-forms']);
  });
});

describe('agentEnv', () => {
  it('makes the agent the author and committer, points npm, git and temp files at the agent’s own folders, and names no env file', () => {
    expect(agentEnv('builder', { npmCache: '/cache', configHome: '/config', tmpDir: '/tmp/agent-board/t1' })).toEqual({
      GIT_AUTHOR_NAME: 'builder',
      GIT_AUTHOR_EMAIL: 'builder@agent-board.local',
      GIT_COMMITTER_NAME: 'builder',
      GIT_COMMITTER_EMAIL: 'builder@agent-board.local',
      GIT_CONFIG_GLOBAL: '/dev/null',
      npm_config_cache: '/cache',
      XDG_CONFIG_HOME: '/config',
      COMPOSER_HOME: '/config',
      AGENT_BOARD_ENV_FILE: '/dev/null',
      CLAUDE_CODE_TMPDIR: '/tmp/agent-board/t1',
    });
  });

  it('names the socket folder when the task has one', () => {
    const folders = { npmCache: '/cache', configHome: '/config', tmpDir: '/t1', socketDir: '/t1/claude-501' };
    expect(agentEnv('builder', folders)).toMatchObject({ AGENT_BOARD_SOCKET_DIR: '/t1/claude-501' });
  });
});

describe('tool servers', () => {
  const browser = {
    name: 'browser',
    kind: 'local' as const,
    perProject: false,
    command: '/bin/browser',
    args: ['--allowed-origins', 'http://localhost:{{port}}', '--output-dir', '{{outputDir}}'],
    env: { KEY: 'secret' },
    tools: ['browser_navigate', 'browser_take_screenshot'],
  };

  it('allows only the tools each server file lists', () => {
    const input = { worktreePath: '/wt', npmCache: '/npm', configHome: '/cfg', tools: ['Bash'], servers: [browser] };
    const settings = sessionSettings(input) as { permissions: { allow: string[] } };
    expect(settings.permissions.allow).toEqual([
      'Bash',
      'mcp__browser__browser_navigate',
      'mcp__browser__browser_take_screenshot',
    ]);
  });

  it('gives each server its command, secrets and arguments with the task’s port and output folder', () => {
    expect(JSON.parse(mcpConfig([browser], { port: 4517, outputDir: '/out/t1' }))).toEqual({
      mcpServers: {
        browser: {
          command: '/bin/browser',
          args: ['--allowed-origins', 'http://localhost:4517', '--output-dir', '/out/t1'],
          env: { KEY: 'secret' },
        },
      },
    });
    const noPort = JSON.parse(mcpConfig([browser], { outputDir: '/o' })) as {
      mcpServers: { browser: { args: string[] } };
    };
    expect(noPort.mcpServers.browser.args[1]).toBe('http://localhost:');
    expect(JSON.parse(NO_SERVERS)).toEqual({ mcpServers: {} });
  });

  it('gives a remote server its type, URL and headers, leaving its URL unfilled', () => {
    const docs = {
      name: 'docs',
      kind: 'remote' as const,
      perProject: true,
      type: 'sse' as const,
      url: 'https://docs.dev/{{port}}',
      headers: { Authorization: 'Bearer t' },
      tools: ['search'],
    };
    expect(JSON.parse(mcpConfig([docs], { port: 1, outputDir: '/o' }))).toEqual({
      mcpServers: { docs: { type: 'sse', url: 'https://docs.dev/{{port}}', headers: { Authorization: 'Bearer t' } } },
    });
    const input = { worktreePath: '/wt', npmCache: '/npm', configHome: '/cfg', tools: [], servers: [docs] };
    expect((sessionSettings(input) as { permissions: { allow: string[] } }).permissions.allow).toEqual([
      'mcp__docs__search',
    ]);
  });
});
